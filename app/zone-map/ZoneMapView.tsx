"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAuth } from "@/app/components/AuthProvider";
import type { Zone } from "@/app/lib/types";
import {
  getServerSnapshot as plansServerSnapshot,
  getSnapshot as plansSnapshot,
  moveZonePlanToShow,
  removeZonePlan,
  saveZonePlan,
  subscribe as plansSubscribe,
} from "@/app/lib/zone-plans";
import { ZONE_LOOK, parseLine, samplePoints, worse, type ZoneCheckItem } from "./zones";
import { PlaceSearch, type Place } from "./PlaceSearch";
import { RadiusPicker, ResultRow, fmt } from "./ResultCard";
import { WeatherCard } from "./WeatherCard";
import { NearbyCard, type GreenSpot, type GreenVenue, type NearbyFound } from "./NearbyCard";
import { PlanBar } from "./PlanBar";

/* The Zone Map: a street or satellite map with DigitalSky's red and yellow
 * zones drawn over it. Check a point or an area by typing coordinates,
 * searching a place, or clicking the map; see the weather for the event's
 * date and time; find nearby green-zone ground; and keep it all as an event
 * plan (client and date) until the show is confirmed and moved to Shows.
 * Every zone answer comes from DigitalSky's own lookup. */

const WORKSPACE = "flybit_zone_workspace";
const OLD_STORE = "flybit_zone_checks";

type Entry = { label: string; lat: number; lon: number };
/** Leaflet has no types here (see leaflet.d.ts). */
type LMap = ReturnType<typeof L.map>;
type LLayer = ReturnType<typeof L.tileLayer>;
type Sample = { lat: number; lon: number; zone?: Zone; details?: string[]; error?: string };

interface Workspace {
  planId: string | null;
  client: string;
  eventDate: string;
  eventTime: string;
  notes: string;
  items: ZoneCheckItem[];
  selected: string | null;
  status: "planning" | "moved";
  dirty: boolean;
}

const todayISO = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

function blankWorkspace(): Workspace {
  return { planId: null, client: "", eventDate: todayISO(), eventTime: "19:00", notes: "", items: [], selected: null, status: "planning", dirty: false };
}

function loadWorkspace(): Workspace {
  try {
    const raw = localStorage.getItem(WORKSPACE);
    if (raw) {
      const w = { ...blankWorkspace(), ...(JSON.parse(raw) as Partial<Workspace>) };
      // A check cut short by closing the page can't finish now.
      return { ...w, items: (w.items ?? []).filter((i) => i.status !== "checking") };
    }
    const old = JSON.parse(localStorage.getItem(OLD_STORE) ?? "[]") as ZoneCheckItem[];
    return { ...blankWorkspace(), items: Array.isArray(old) ? old.filter((i) => i.status !== "checking") : [] };
  } catch {
    return blankWorkspace();
  }
}

async function checkItem(item: ZoneCheckItem): Promise<Partial<ZoneCheckItem>> {
  const points = samplePoints(item.lat, item.lon, item.radius);
  const res = await fetch("/api/zone-check/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ points }),
  });
  const body = (await res.json().catch(() => ({}))) as { results?: Sample[]; error?: string };
  if (!res.ok || !body.results) return { status: "error", error: body.error ?? `The check failed (${res.status}).` };

  const counts: Record<Zone, number> = { green: 0, yellow: 0, red: 0 };
  let zone: Zone | undefined;
  let failed = 0;
  const details = new Set<string>();
  for (const s of body.results) {
    if (!s.zone) {
      failed++;
      continue;
    }
    counts[s.zone]++;
    zone = zone ? worse(zone, s.zone) : s.zone;
    s.details?.forEach((d) => details.add(d));
  }
  const samples = body.results.map((s) => ({ lat: s.lat, lon: s.lon, zone: s.zone }));
  if (!zone) return { status: "error", error: body.results[0]?.error ?? "DigitalSky did not answer.", samples };
  return { status: "done", zone, counts, failed, details: Array.from(details), samples, error: undefined };
}

export function ZoneMapView() {
  const { can } = useAuth();
  const plansState = useSyncExternalStore(plansSubscribe, plansSnapshot, plansServerSnapshot);
  const [ws, setWs] = useState<Workspace>(loadWorkspace);
  const [mode, setMode] = useState<"coords" | "place">("place");
  const [coordsText, setCoordsText] = useState("");
  const [coordsError, setCoordsError] = useState("");
  const [radius, setRadius] = useState(0);
  const [base, setBase] = useState<"street" | "satellite">("street");
  const [showZones, setShowZones] = useState(true);
  const [nearby, setNearby] = useState<NearbyFound | null>(null);
  /** What is being exported right now: an item id with "img"/"pdf", or "all". */
  const [exporting, setExporting] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("");

  const items = ws.items;
  const selected = ws.selected;
  const current = items.find((i) => i.id === selected) ?? null;

  /** Changes to the plan's contents mark it unsaved. */
  const edit = (patch: Partial<Workspace> | ((w: Workspace) => Partial<Workspace>)) =>
    setWs((w) => ({ ...w, ...(typeof patch === "function" ? patch(w) : patch), dirty: true }));
  const setItems = (fn: (prev: ZoneCheckItem[]) => ZoneCheckItem[]) => edit((w) => ({ items: fn(w.items) }));
  const setSelected = (id: string | null) => setWs((w) => ({ ...w, selected: id }));

  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layers = useRef<{ street: LLayer; satellite: LLayer; labels: LLayer; zones: LLayer; drawn: LLayer } | null>(null);
  const clickCheck = useRef<(lat: number, lon: number) => void>(() => {});

  // Keep the workspace between visits.
  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE, JSON.stringify({ ...ws, items: ws.items.slice(0, 100) }));
    } catch {
      /* private window */
    }
  }, [ws]);

  // The map itself, made once.
  useEffect(() => {
    if (!mapEl.current) return;
    const m = L.map(mapEl.current, { zoomControl: true, minZoom: 4, maxZoom: 20 }).setView([22.6, 79.5], 5);
    const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution: "© OpenStreetMap contributors",
    });
    const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 20,
      maxNativeZoom: 18,
      attribution: "Imagery © Esri",
    });
    const labels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 20,
      maxNativeZoom: 18,
      zIndex: 3,
    });
    const zones = L.tileLayer("/api/zones/tile/{z}/{x}/{y}", {
      minZoom: 5,
      maxZoom: 20,
      zIndex: 5,
      attribution: "Zones: DigitalSky (AAI)",
    });
    const drawn = L.layerGroup().addTo(m);
    street.addTo(m);
    zones.addTo(m);
    m.on("click", (e: { latlng: { lat: number; lng: number } }) => clickCheck.current(e.latlng.lat, e.latlng.lng));
    map.current = m;
    layers.current = { street, satellite, labels, zones, drawn };
    return () => {
      m.remove();
      map.current = null;
      layers.current = null;
    };
  }, []);

  // Base map and zone overlay switches.
  useEffect(() => {
    const m = map.current;
    const l = layers.current;
    if (!m || !l) return;
    const sat = base === "satellite";
    for (const [layer, on] of [[l.street, !sat], [l.satellite, sat], [l.labels, sat], [l.zones, showZones]] as const) {
      if (on && !m.hasLayer(layer)) layer.addTo(m);
      if (!on && m.hasLayer(layer)) m.removeLayer(layer);
    }
    if (sat) l.street.bringToBack();
  }, [base, showZones]);

  // Draw: the current place strongly, earlier ones faintly, and any green spots found.
  useEffect(() => {
    const l = layers.current;
    if (!l) return;
    l.drawn.clearLayers();
    for (const item of [...items].sort((a) => (a.id === selected ? 1 : -1))) {
      const color = item.zone ? ZONE_LOOK[item.zone].color : item.status === "error" ? "#737373" : "#2563eb";
      const isSel = item.id === selected;
      if (isSel && item.radius > 0) {
        L.circle([item.lat, item.lon], {
          radius: item.radius,
          color,
          weight: 3,
          dashArray: item.status === "checking" ? "6 6" : undefined,
          fillColor: color,
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(l.drawn);
        for (const s of item.samples ?? []) {
          if (s.lat === item.lat && s.lon === item.lon) continue;
          L.circleMarker([s.lat, s.lon], {
            radius: 4,
            color: "#fff",
            weight: 1,
            fillColor: s.zone ? ZONE_LOOK[s.zone].color : "#737373",
            fillOpacity: 1,
            interactive: false,
          }).addTo(l.drawn);
        }
      }
      const name = item.label || `${fmt(item.lat)}, ${fmt(item.lon)}`;
      const state = item.zone ? ZONE_LOOK[item.zone].label : item.status === "checking" ? "Checking…" : "Could not check";
      L.circleMarker([item.lat, item.lon], {
        radius: isSel ? 10 : 6,
        color: "#fff",
        weight: isSel ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: isSel ? 1 : 0.55,
      })
        .bindTooltip(`<b>${name.replace(/</g, "&lt;")}</b><br>${state}`, { direction: "top", offset: [0, -8] })
        .on("click", (e: { originalEvent: Event }) => {
          L.DomEvent.stopPropagation(e.originalEvent);
          setSelected(item.id);
        })
        .addTo(l.drawn);
    }
    if (nearby) {
      nearby.spots.forEach((s, i) => {
        L.circle([s.lat, s.lon], {
          radius: nearby.clearance,
          color: "#059669",
          weight: 2,
          dashArray: "5 5",
          fillColor: "#10b981",
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(l.drawn);
        L.marker([s.lat, s.lon], {
          icon: L.divIcon({
            className: "",
            html: `<div style="width:24px;height:24px;border-radius:9999px;background:#059669;color:#fff;font:700 12px/24px system-ui;text-align:center;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4)">${i + 1}</div>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          }),
        })
          .bindTooltip(`Green spot ${i + 1}: ${s.distanceKm} km ${s.direction}${s.land ? `<br>${s.land}` : ""}`, { direction: "top", offset: [0, -12] })
          .addTo(l.drawn);
      });
      nearby.venues.forEach((v, i) => {
        L.marker([v.lat, v.lon], {
          icon: L.divIcon({
            className: "",
            html: `<div style="padding:0 5px;height:22px;border-radius:5px;background:#047857;color:#fff;font:700 11px/22px system-ui;text-align:center;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4)">V${i + 1}</div>`,
            iconSize: [30, 22],
            iconAnchor: [15, 11],
          }),
        })
          .bindTooltip(`<b>${v.name.replace(/</g, "&lt;")}</b><br>${v.kind} · ${v.distanceKm} km ${v.direction} · green`, { direction: "top", offset: [0, -12] })
          .addTo(l.drawn);
      });
    }
  }, [items, selected, nearby]);

  function focus(item: Pick<ZoneCheckItem, "lat" | "lon" | "radius">) {
    const m = map.current;
    if (!m) return;
    if (item.radius > 0) m.fitBounds(L.latLng(item.lat, item.lon).toBounds(item.radius * 2.6), { maxZoom: 17 });
    else m.setView([item.lat, item.lon], Math.max(m.getZoom(), 14));
  }

  function run(entries: Entry[], r: number) {
    const fresh: ZoneCheckItem[] = entries.map((e) => ({
      id: crypto.randomUUID(),
      label: e.label,
      lat: e.lat,
      lon: e.lon,
      radius: r,
      status: "checking",
      checkedAt: new Date().toISOString(),
    }));
    edit((w) => ({ items: [...fresh, ...w.items], selected: fresh[0]?.id ?? w.selected }));

    const m = map.current;
    if (m && fresh.length === 1) focus(fresh[0]);
    else if (m && fresh.length > 1) m.fitBounds(L.latLngBounds(fresh.map((f) => [f.lat, f.lon])).pad(0.2), { maxZoom: 15 });

    // Two at a time, so a long list doesn't swamp DigitalSky.
    let next = 0;
    const worker = async () => {
      while (next < fresh.length) {
        const item = fresh[next++];
        let patch: Partial<ZoneCheckItem>;
        try {
          patch = await checkItem(item);
        } catch {
          patch = { status: "error", error: "Could not reach the desk's server." };
        }
        setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));
        if (!item.label) {
          fetch(`/api/geocode?lat=${item.lat}&lon=${item.lon}`)
            .then((res) => res.json())
            .then((j: { name?: string }) => {
              const label = j.name?.split(", ").slice(0, 3).join(", ");
              if (label) setItems((prev) => prev.map((i) => (i.id === item.id && !i.label ? { ...i, label } : i)));
            })
            .catch(() => {});
        }
      }
    };
    void Promise.all([worker(), worker()]);
  }

  // The map's click handler always uses the latest radius.
  useEffect(() => {
    clickCheck.current = (lat, lon) => run([{ label: "", lat, lon }], radius);
  });

  function submitCoords(e: FormEvent) {
    e.preventDefault();
    const lines = coordsText.split(/\n|;/).map((l) => l.trim()).filter(Boolean);
    const entries: Entry[] = [];
    const bad: string[] = [];
    for (const line of lines) {
      const p = parseLine(line);
      if (p) entries.push(p);
      else bad.push(line);
    }
    if (entries.length === 0) {
      setCoordsError("Enter latitude, longitude — e.g. 23.0225, 72.5714.");
      return;
    }
    if (entries.length > 25) {
      setCoordsError("Check up to 25 points at a time.");
      return;
    }
    setCoordsError(bad.length ? `Skipped ${bad.length} line${bad.length > 1 ? "s" : ""} without coordinates.` : "");
    run(entries, radius);
  }

  function pickPlace(p: Place) {
    run([{ label: p.name, lat: p.lat, lon: p.lon }], radius);
    // Show the whole place when it's bigger than the checked area (a city, a lake).
    const m = map.current;
    if (m && p.bbox && radius === 0) {
      const [south, north, west, east] = p.bbox;
      if (north - south > 0.002 || east - west > 0.002) m.fitBounds([[south, west], [north, east]], { maxZoom: 17, padding: [30, 30] });
    }
  }

  const mapCentre = () => {
    const c = map.current?.getCenter();
    return c && map.current.getZoom() >= 8 ? { lat: c.lat, lon: c.lng } : null;
  };

  /* ---------- downloads ---------- */

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const fileName = (item: ZoneCheckItem | null, ext: string) => {
    const stem = item
      ? (item.label || `${fmt(item.lat)}_${fmt(item.lon)}`).replace(/[^\w\s.-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60)
      : `zone-report-${(ws.client || "").replace(/[^\w\s.-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "places"}-${todayISO()}`;
    return `${stem || "zone-check"}.${ext}`;
  };

  /** The plan's client, date and time, printed with the weather on screenshots and PDFs. */
  const eventInfo = () => ({ client: ws.client.trim(), date: ws.eventDate, time: ws.eventTime });

  async function screenshot(item: ZoneCheckItem) {
    setExporting(`${item.id}:img`);
    setNotice("");
    try {
      const res = await fetch("/api/zone-check/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: item.lat, lon: item.lon, radius: item.radius, label: item.label, base, event: eventInfo() }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The screenshot failed.");
      save(await res.blob(), fileName(item, "png"));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "The screenshot failed.");
    } finally {
      setExporting(null);
    }
  }

  async function report(list: ZoneCheckItem[], key: string) {
    if (list.length === 0) return;
    if (list.length > 15) {
      setNotice("A report can hold up to 15 places. Remove some from the history, or make a PDF from each.");
      return;
    }
    setExporting(key);
    setNotice("");
    try {
      const res = await fetch("/api/zone-check/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base, event: eventInfo(), checks: list.map((i) => ({ lat: i.lat, lon: i.lon, radius: i.radius, label: i.label })) }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The PDF failed.");
      const skipped = Number(res.headers.get("X-Skipped") ?? 0);
      save(await res.blob(), fileName(list.length === 1 ? list[0] : null, "pdf"));
      if (skipped) setNotice(`${skipped} place${skipped > 1 ? "s" : ""} could not be checked and ${skipped > 1 ? "were" : "was"} left out.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "The PDF failed.");
    } finally {
      setExporting(null);
    }
  }

  function recheck(item: ZoneCheckItem) {
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    run([{ label: item.label, lat: item.lat, lon: item.lon }], item.radius);
  }

  function remove(id: string) {
    edit((w) => {
      const rest = w.items.filter((i) => i.id !== id);
      return { items: rest, selected: w.selected === id ? (rest[0]?.id ?? null) : w.selected };
    });
  }

  /* ---------- plans ---------- */

  const plans = plansState?.plans ?? null;
  const openPlan = ws.planId ? plans?.find((p) => p.id === ws.planId) : undefined;

  function confirmLeave(): boolean {
    return !ws.dirty || ws.items.length === 0 || window.confirm("This plan has unsaved changes. Leave it without saving?");
  }

  function openPlanById(id: string | null) {
    if (id === ws.planId || !confirmLeave()) return;
    setNearby(null);
    if (!id) {
      setWs(blankWorkspace());
      return;
    }
    const p = plans?.find((x) => x.id === id);
    if (!p) return;
    setWs({
      planId: p.id,
      client: p.client,
      eventDate: p.eventDate || todayISO(),
      eventTime: p.eventTime || "19:00",
      notes: p.notes,
      items: p.sites,
      selected: p.chosenSiteId ?? p.sites[0]?.id ?? null,
      status: p.status,
      dirty: false,
    });
    const first = p.sites.find((s) => s.id === p.chosenSiteId) ?? p.sites[0];
    if (first) focus(first);
  }

  const draft = () => ({
    client: ws.client.trim(),
    eventDate: ws.eventDate,
    eventTime: ws.eventTime,
    notes: ws.notes,
    sites: ws.items.filter((i) => i.status !== "checking"),
    chosenSiteId: ws.selected ?? undefined,
    status: ws.status,
    showId: openPlan?.showId,
  });

  function savePlan() {
    if (!ws.client.trim()) {
      setNotice("Add the client name before saving the plan.");
      return;
    }
    try {
      const id = saveZonePlan(draft(), ws.planId);
      setWs((w) => ({ ...w, planId: id, dirty: false }));
      setNotice("");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "The plan could not be saved.");
    }
  }

  function moveToShows() {
    if (!current || current.status !== "done") return;
    const label = current.label || `${fmt(current.lat)}, ${fmt(current.lon)}`;
    if (
      !window.confirm(
        `Create a show (inquiry) for "${ws.client}" on ${ws.eventDate} at ${ws.eventTime}?\n\nPlace: ${label}\nZone: ${current.zone ? ZONE_LOOK[current.zone].label : "?"}\n\nYou can fill in the rest on the Shows page.`,
      )
    )
      return;
    try {
      const id = ws.planId ?? saveZonePlan(draft(), null);
      moveZonePlanToShow(id, draft(), current);
      setWs((w) => ({ ...w, planId: id, status: "moved", dirty: false }));
      setNotice(`Moved to Shows: a new inquiry for ${ws.client} was created.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not create the show.");
    }
  }

  function deletePlan() {
    if (!ws.planId || !window.confirm(`Delete the plan "${ws.client || "No client"}"? The show in Shows (if moved) stays.`)) return;
    removeZonePlan(ws.planId);
    setWs(blankWorkspace());
    setNearby(null);
  }

  const moveBlocked = !can("shows", "create")
    ? "Your role can't create shows."
    : !ws.client.trim()
      ? "Add the client name first."
      : !current || current.status !== "done"
        ? "Check the show's place first — the one open is used."
        : "";

  /* ---------- nearby ---------- */

  function addSpot(s: GreenSpot, i: number, clearance: number) {
    const from = current?.label?.split(",")[0] || "the place";
    run([{ label: `Green spot ${i + 1} · ${s.distanceKm} km ${s.direction} of ${from}`, lat: s.lat, lon: s.lon }], clearance);
  }

  function addVenue(v: GreenVenue, clearance: number) {
    run([{ label: `${v.name}${v.kind ? ` (${v.kind})` : ""}`, lat: v.lat, lon: v.lon }], Math.min(clearance, 300));
  }

  const done = items.filter((i) => i.status === "done");
  const tab = (on: boolean) =>
    `flex-1 rounded-md px-3 py-1 text-xs font-medium ${on ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-500 hover:text-neutral-800"}`;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h1 className="text-xl font-semibold text-neutral-900">Zone Map</h1>
        <p className="text-sm text-neutral-500">Red, yellow or green zone, weather on the day, and green ground nearby — from DigitalSky (AAI).</p>
      </div>

      <PlanBar
        plans={plans}
        plansError={plansState?.error ?? null}
        planId={ws.planId}
        client={ws.client}
        eventDate={ws.eventDate}
        eventTime={ws.eventTime}
        status={ws.status}
        dirty={ws.dirty && (ws.items.length > 0 || !!ws.client)}
        savedAt={openPlan?.updatedAt ?? ""}
        onOpen={openPlanById}
        onClient={(v) => edit({ client: v })}
        onDate={(v) => edit({ eventDate: v })}
        onTime={(v) => edit({ eventTime: v })}
        onSave={savePlan}
        onMove={moveToShows}
        onDelete={deletePlan}
        moveBlocked={moveBlocked}
      />

      {notice && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {notice}{" "}
          <button type="button" className="underline" onClick={() => setNotice("")}>
            Dismiss
          </button>
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-[330px_minmax(0,1fr)]">
        {/* Left: inputs, the current place, weather, nearby green */}
        <div className="flex min-h-0 flex-col gap-3 lg:h-[calc(100vh-15rem)] lg:overflow-y-auto lg:pr-1">
          <div className="rounded-xl border border-neutral-200 bg-white p-3">
            <div className="flex gap-1 rounded-lg bg-neutral-100 p-1">
              <button type="button" className={tab(mode === "place")} onClick={() => setMode("place")}>
                Place / area
              </button>
              <button type="button" className={tab(mode === "coords")} onClick={() => setMode("coords")}>
                Coordinates
              </button>
            </div>
            {mode === "coords" ? (
              <form onSubmit={submitCoords} className="mt-2 flex flex-col gap-2">
                <textarea
                  rows={2}
                  aria-label="Coordinates, one point per line"
                  className="w-full resize-y rounded-md border border-neutral-300 px-2.5 py-1.5 font-mono text-xs outline-none focus:border-neutral-900"
                  placeholder={"23.0225, 72.5714\nVenue B: 21.1702, 72.8311"}
                  value={coordsText}
                  onChange={(e) => setCoordsText(e.target.value)}
                />
                {coordsError && <p className="text-[11px] text-amber-700">{coordsError}</p>}
                <div className="flex gap-2">
                  <div className="flex-1">
                    <RadiusPicker value={radius} onChange={setRadius} />
                  </div>
                  <button type="submit" className="rounded-md bg-neutral-900 px-3 text-xs font-medium text-white hover:bg-neutral-800">
                    Check
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-2 flex flex-col gap-2">
                <PlaceSearch onPick={pickPlace} bias={mapCentre} placeholder="Search a place, venue or address" />
                <RadiusPicker value={radius} onChange={setRadius} />
              </div>
            )}
            <p className="mt-1.5 text-[11px] text-neutral-400">Or click anywhere on the map.</p>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-white">
            <div className="border-b border-neutral-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">Current location</div>
            {current ? (
              <ul>
                <ResultRow
                  item={current}
                  selected={false}
                  onShow={() => focus(current)}
                  onRecheck={() => recheck(current)}
                  onRemove={() => remove(current.id)}
                  exporting={exporting?.startsWith(current.id) ? (exporting.endsWith("img") ? "img" : "pdf") : exporting ? "other" : null}
                  onScreenshot={() => void screenshot(current)}
                  onPdf={() => void report([current], `${current.id}:pdf`)}
                />
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-sm text-neutral-400">Search a place, enter coordinates or click the map.</p>
            )}
          </div>

          <WeatherCard
            lat={current?.lat ?? null}
            lon={current?.lon ?? null}
            date={ws.eventDate}
            time={ws.eventTime}
            onDate={(v) => edit({ eventDate: v })}
            onTime={(v) => edit({ eventTime: v })}
          />

          <NearbyCard
            site={current && current.status === "done" ? { id: current.id, lat: current.lat, lon: current.lon, label: current.label } : null}
            found={nearby}
            onFound={(f) => {
              setNearby(f);
              const m = map.current;
              if (f && m && current) {
                m.fitBounds(L.latLng(current.lat, current.lon).toBounds(f.rangeKm * 2000), { maxZoom: 15 });
              }
            }}
            onShow={(s) => map.current?.setView([s.lat, s.lon], 16)}
            onUse={addSpot}
            onUseVenue={addVenue}
          />
        </div>

        {/* Right: the history button, then the map */}
        <div className="flex min-h-0 flex-col gap-2 lg:h-[calc(100vh-15rem)]">
          <div className="relative flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-2 py-1.5">
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              aria-expanded={historyOpen}
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                historyOpen ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 text-neutral-800 hover:bg-neutral-50"
              }`}
            >
              <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                <path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6M3.5 3.5v3h3" />
                <path d="M10 6.5V10l2.5 1.5" />
              </svg>
              Search history ({items.length})
              <span className="text-[10px]">{historyOpen ? "▲" : "▼"}</span>
            </button>
            {current && (
              <span className="min-w-0 flex-1 truncate text-xs text-neutral-500">
                Showing: <span className="font-medium text-neutral-800">{current.label || `${fmt(current.lat)}, ${fmt(current.lon)}`}</span>
              </span>
            )}
            {!current && <span className="flex-1" />}
            {done.length > 0 && (
              <button
                type="button"
                disabled={!!exporting}
                onClick={() => void report(done, "all")}
                title="One PDF with every place in the history"
                className="shrink-0 rounded-md bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-neutral-800 disabled:bg-neutral-300"
              >
                {exporting === "all" ? "Making PDF…" : `PDF all (${done.length})`}
              </button>
            )}

            {historyOpen && (
              <>
                {/* Clicking anywhere else closes the list. */}
                <div className="fixed inset-0 z-[690]" onClick={() => setHistoryOpen(false)} aria-hidden />
                <div
                  className="absolute left-0 top-full z-[700] mt-1 flex max-h-[60vh] w-[min(440px,100%)] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl"
                  onKeyDown={(e) => e.key === "Escape" && setHistoryOpen(false)}
                >
                  <div className="flex items-center gap-2 border-b border-neutral-100 p-2">
                    <input
                      autoFocus
                      value={historyFilter}
                      onChange={(e) => setHistoryFilter(e.target.value)}
                      placeholder="Filter history"
                      className="min-w-0 flex-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-neutral-900"
                    />
                    {items.length > 0 && (
                      <button
                        type="button"
                        className="shrink-0 px-1 text-xs text-neutral-500 hover:text-red-600"
                        onClick={() => {
                          if (window.confirm("Clear the whole search history?")) {
                            edit({ items: [], selected: null });
                            setNearby(null);
                            setHistoryOpen(false);
                          }
                        }}
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                  <ul className="min-h-0 flex-1 overflow-y-auto py-1">
                    {items.length === 0 && <li className="px-4 py-6 text-center text-sm text-neutral-400">No searches yet.</li>}
                    {items
                      .filter((i) => {
                        const q = historyFilter.trim().toLowerCase();
                        return !q || `${i.label} ${i.lat} ${i.lon} ${i.zone ?? ""}`.toLowerCase().includes(q);
                      })
                      .map((i) => (
                        <li key={i.id} className={`flex items-center gap-2 px-3 py-2 hover:bg-neutral-50 ${i.id === selected ? "bg-neutral-100" : ""}`}>
                          <button
                            type="button"
                            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                            onClick={() => {
                              setSelected(i.id);
                              focus(i);
                              setHistoryOpen(false);
                            }}
                          >
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                i.zone ? ZONE_LOOK[i.zone].badge : i.status === "checking" ? "animate-pulse bg-blue-100 text-blue-800" : "bg-neutral-200 text-neutral-700"
                              }`}
                            >
                              {i.zone ? i.zone : i.status === "checking" ? "…" : "?"}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-neutral-900">{i.label || `${fmt(i.lat)}, ${fmt(i.lon)}`}</span>
                              <span className="block truncate text-[11px] text-neutral-500">
                                {fmt(i.lat)}, {fmt(i.lon)}
                                {i.radius ? ` · ${i.radius >= 1000 ? `${i.radius / 1000} km` : `${i.radius} m`} area` : ""}
                                {i.checkedAt ? ` · ${new Date(i.checkedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label="Remove from history"
                            onClick={() => remove(i.id)}
                            className="shrink-0 px-1 text-neutral-400 hover:text-red-600"
                          >
                            ×
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              </>
            )}
          </div>

          <div className="relative h-[65vh] overflow-hidden rounded-xl border border-neutral-200 lg:h-auto lg:flex-1">
            <div ref={mapEl} className="absolute inset-0 z-0 cursor-crosshair" />
            <div className="absolute left-14 top-3 z-[600] w-[min(360px,calc(100%-11rem))]">
              <PlaceSearch onPick={pickPlace} bias={mapCentre} placeholder="Search Zone Map" />
            </div>
            <div className="absolute right-3 top-3 z-[500] flex flex-col items-end gap-2">
              <div className="flex overflow-hidden rounded-md border border-neutral-300 bg-white text-xs font-medium shadow-sm">
                {(["street", "satellite"] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setBase(b)}
                    className={`px-3 py-1.5 capitalize ${base === b ? "bg-neutral-900 text-white" : "text-neutral-700 hover:bg-neutral-50"}`}
                  >
                    {b}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow-sm">
                <input type="checkbox" checked={showZones} onChange={(e) => setShowZones(e.target.checked)} />
                Show zones
              </label>
            </div>
            <div className="absolute bottom-6 left-3 z-[500] rounded-md border border-neutral-200 bg-white/95 px-3 py-2 text-[11px] text-neutral-700 shadow-sm">
              <div className="mb-1 font-semibold text-neutral-900">DigitalSky zones</div>
              <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-red-500 bg-red-500/40" /> Red — no flying without central govt. permission</div>
              <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-yellow-400 bg-yellow-400/40" /> Yellow — ATC permission needed</div>
              <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-neutral-300 bg-white" /> Unshaded — green</div>
              {nearby && <div className="flex items-center gap-2"><span className="size-3 rounded-full bg-emerald-600" /> Green spot found nearby</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
