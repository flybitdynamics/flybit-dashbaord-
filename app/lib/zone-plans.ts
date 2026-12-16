import { collection, deleteDoc, doc, onSnapshot, setDoc } from "firebase/firestore";
import { getDb, isFirebaseConfigured } from "./firebase";
import { newId } from "./storage";
import { recordActivity, upsertShow } from "./store";
import { emptyShow, type Zone } from "./types";
import type { ZoneCheckItem } from "@/app/zone-map/zones";

/* Event plans made on the Zone Map: a client, a date, and the places checked
 * for them. Kept apart from shows — an inquiry can be scouted here first, and
 * moved to Shows only once it is confirmed. */

const PLANS = "zonePlans";

export interface ZonePlan {
  id: string;
  client: string;
  /** YYYY-MM-DD */
  eventDate: string;
  /** HH:MM */
  eventTime: string;
  notes: string;
  sites: ZoneCheckItem[];
  /** The place picked for the show, if one is. */
  chosenSiteId?: string;
  status: "planning" | "moved";
  /** The show it became. */
  showId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ZonePlansState {
  plans: ZonePlan[];
  error: string | null;
}

let plans: ZonePlan[] = [];
let error: string | null = null;
let seen = false;
let state: ZonePlansState | null = null;
const listeners = new Set<() => void>();
let detach: (() => void) | null = null;

function publish() {
  if (!seen && error === null) return;
  state = { plans: [...plans].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), error };
  for (const listener of listeners) listener();
}

function fail(reason: unknown) {
  const code = (reason as { code?: string })?.code ?? "";
  error =
    code === "permission-denied"
      ? "Firestore refused the request. Add the zonePlans rules (see firestore.rules) in the Firebase console."
      : code === "unavailable"
        ? "Cannot reach Firestore right now. Changes will sync when the connection returns."
        : reason instanceof Error
          ? reason.message
          : "Something went wrong talking to Firestore.";
  publish();
}

function normalize(id: string, raw: Partial<ZonePlan>): ZonePlan {
  return {
    id,
    client: String(raw.client ?? ""),
    eventDate: String(raw.eventDate ?? ""),
    eventTime: String(raw.eventTime ?? "19:00"),
    notes: String(raw.notes ?? ""),
    sites: Array.isArray(raw.sites) ? raw.sites : [],
    chosenSiteId: raw.chosenSiteId || undefined,
    status: raw.status === "moved" ? "moved" : "planning",
    showId: raw.showId || undefined,
    createdAt: String(raw.createdAt ?? ""),
    updatedAt: String(raw.updatedAt ?? raw.createdAt ?? ""),
  };
}

function attach() {
  const db = getDb();
  if (!db) {
    error = isFirebaseConfigured ? "Firestore could not start." : "Firebase is not configured.";
    publish();
    return;
  }
  detach = onSnapshot(
    collection(db, PLANS),
    (snap) => {
      plans = snap.docs.map((d) => normalize(d.id, d.data() as Partial<ZonePlan>));
      seen = true;
      error = null;
      publish();
    },
    fail,
  );
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && !detach) attach();
  return () => {
    listeners.delete(listener);
  };
}

export const getSnapshot = (): ZonePlansState | null => state;
export const getServerSnapshot = (): ZonePlansState | null => null;

function db() {
  const instance = getDb();
  if (!instance) throw new Error("Firestore is not configured.");
  return instance;
}

/** Firestore refuses `undefined`; a JSON round trip drops it. */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const title = (p: Pick<ZonePlan, "client" | "eventDate">) => p.client || `Plan ${p.eventDate || ""}`.trim();

export function saveZonePlan(draft: Omit<ZonePlan, "id" | "createdAt" | "updatedAt">, id: string | null): string {
  const planId = id ?? newId();
  const previous = id ? plans.find((p) => p.id === id) : null;
  const now = new Date().toISOString();
  const body = plain({
    ...draft,
    // The dots drawn for an area are only for the screen.
    sites: draft.sites.map((s) => ({ ...s, samples: undefined })),
    createdAt: previous?.createdAt || now,
    updatedAt: now,
  });
  setDoc(doc(db(), PLANS, planId), body).catch(fail);
  recordActivity(
    previous ? "edit" : "create",
    "zonePlan",
    planId,
    title(draft),
    `${previous ? "Updated" : "Saved"} zone plan "${title(draft)}" — ${draft.sites.length} place${draft.sites.length === 1 ? "" : "s"}`,
  );
  return planId;
}

export function removeZonePlan(id: string): void {
  const target = plans.find((p) => p.id === id);
  deleteDoc(doc(db(), PLANS, id)).catch(fail);
  recordActivity("delete", "zonePlan", id, target ? title(target) : "Zone plan", `Removed zone plan "${target ? title(target) : id}"`);
}

/** Turns a confirmed plan into a show (an inquiry, to fill in on the Shows
 *  page) with the chosen place, its zone and the DigitalSky findings. */
export function moveZonePlanToShow(planId: string, plan: Omit<ZonePlan, "id" | "createdAt" | "updatedAt">, site: ZoneCheckItem): string {
  const coordinates = `${site.lat.toFixed(6)}, ${site.lon.toFixed(6)}`;
  const zone: Zone = site.zone ?? "yellow";
  const base = emptyShow();
  const showId = upsertShow(
    {
      ...base,
      client: plan.client,
      showDate: plan.eventDate || base.showDate,
      showStartTime: plan.eventTime || base.showStartTime,
      area: site.label.split(",")[0] ?? "",
      venueAddress: site.label,
      coordinates,
      zone,
      ...(site.zone
        ? {
            zoneCheck: {
              zone: site.zone,
              coordinates,
              screenshotUrl: "",
              checkedAt: new Date().toISOString(),
              details: site.details ?? [],
            },
          }
        : {}),
      notes: [plan.notes, `Scouted on the Zone Map${site.radius ? ` (area ${site.radius} m around)` : ""}.`].filter(Boolean).join("\n"),
    },
    null,
  );
  saveZonePlan({ ...plan, chosenSiteId: site.id, status: "moved", showId }, planId);
  return showId;
}
