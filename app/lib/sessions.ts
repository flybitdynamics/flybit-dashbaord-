import { User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { getDb } from "./firebase";
import { newId } from "./storage";
import { UserProfile } from "./permissions";

/* Every browser someone signs in on gets a session document. The browser
   keeps an eye on its own document: when it is marked ended — by the person
   from another device, or by the super admin — it signs itself out. Firebase
   Authentication cannot end another device's sign-in from the browser, so
   this is how the desk does it. */

export const SESSIONS = "sessions";

/** Counted as online when seen within this long. */
export const ONLINE_MS = 10 * 60 * 1000;
const HEARTBEAT_MS = 4 * 60 * 1000;
const KICKED_KEY = "flybit_signed_out_by";

export interface DeviceSession {
  id: string;
  uid: string;
  name: string;
  email: string;
  /** "Mac", "Windows PC", "iPhone", "Android phone"… */
  device: string;
  /** "Chrome 131" */
  browser: string;
  /** "macOS 15", "Windows 11", "Android 14", "iOS 18.2" — when the browser says. */
  os?: string;
  /** The phone or tablet model, e.g. "SM-S918B", when the browser says. */
  model?: string;
  /** A name the person gave this device, e.g. "Office laptop". */
  label?: string;
  /** The graphics chip, e.g. "Apple M2" or "NVIDIA GeForce RTX 3060". */
  gpu?: string;
  /** The internet address it last signed in or opened the desk from. */
  ip?: string;
  /** Roughly where that address is, e.g. "Ahmedabad, Gujarat, India". */
  location?: string;
  /** The internet provider, e.g. "Reliance Jio". */
  isp?: string;
  signedInAt: string;
  lastSeen: string;
  /** Set when someone ends this session; the device then signs out. */
  revoked?: boolean;
  revokedBy?: string;
}

/** A plain description of the browser and device from its user agent. */
export function describeDevice(ua: string): { device: string; browser: string } {
  const device = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? "Android phone"
          : "Android tablet"
        : /Macintosh|Mac OS X/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows PC"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux PC"
                : "Unknown device";
  const pick = (re: RegExp, label: string) => {
    const m = ua.match(re);
    return m ? `${label} ${m[1].split(".")[0]}` : null;
  };
  const browser =
    pick(/Edg\/([\d.]+)/, "Edge") ??
    pick(/OPR\/([\d.]+)/, "Opera") ??
    pick(/SamsungBrowser\/([\d.]+)/, "Samsung Internet") ??
    pick(/Firefox\/([\d.]+)/, "Firefox") ??
    pick(/CriOS\/([\d.]+)/, "Chrome") ??
    pick(/Chrome\/([\d.]+)/, "Chrome") ??
    pick(/Version\/([\d.]+).*Safari/, "Safari") ??
    "Browser";
  return { device, browser };
}

/** Turns a phone's model code into the name people know it by, where the
 *  code follows a known pattern; otherwise the code is kept as it is. */
export function friendlyModel(code: string): string {
  const c = code.trim();
  if (!c) return "";
  const sm = c.match(/^SM-([A-Z])(\d)(\d)(\d)/i);
  if (sm) {
    const [, series, a, b, c3] = sm;
    const s = series.toUpperCase();
    if (s === "S" && a === "9") {
      // SM-S911 Galaxy S23, SM-S916 S23+, SM-S918 S23 Ultra, SM-S921 S24…
      const gen = { "0": 22, "1": 23, "2": 24, "3": 25, "4": 26 }[b];
      const tier = { "1": "", "6": "+", "8": " Ultra", "7": " FE", "0": "" }[c3] ?? "";
      if (gen) return `Samsung Galaxy S${gen}${tier}`;
    }
    if (s === "F" && a === "9") return "Samsung Galaxy Z Fold";
    if (s === "F" && a === "7") return "Samsung Galaxy Z Flip";
    if (s === "A" || s === "M" || s === "F" || s === "E") return `Samsung Galaxy ${s}${a}${b}`;
    if (s === "X" || s === "T" || s === "P") return "Samsung Galaxy Tab";
    return `Samsung ${c}`;
  }
  if (/^Pixel/i.test(c)) return `Google ${c}`;
  if (/^RMX/i.test(c)) return `Realme ${c}`;
  if (/^CPH/i.test(c)) return `OPPO / OnePlus ${c}`;
  if (/^(V2\d{3}|I2\d{3})/i.test(c)) return `vivo ${c}`;
  if (/^(Redmi|POCO|Mi )/i.test(c)) return `Xiaomi ${c}`;
  if (/^(moto|XT\d)/i.test(c)) return `Motorola ${c}`;
  if (/^(Nokia|TA-)/i.test(c)) return `Nokia ${c}`;
  if (/^(ONEPLUS|[A-Z]{2}\d{4}$)/i.test(c)) return /^ONEPLUS/i.test(c) ? c.replace(/^ONEPLUS/i, "OnePlus") : c;
  return c;
}

/** iPhones and iPads never name their model; their screen size narrows it down. */
function appleModel(device: string): string {
  if (device !== "iPhone" && device !== "iPad") return "";
  const w = Math.min(screen.width, screen.height);
  const h = Math.max(screen.width, screen.height);
  if (device === "iPad") return h >= 1366 ? 'iPad Pro 12.9" / 13"' : h >= 1180 ? "iPad Air / iPad Pro 11\"" : "iPad";
  const sizes: Record<string, string> = {
    "440x956": "iPhone 16 Pro Max",
    "402x874": "iPhone 16 Pro",
    "430x932": "iPhone 14/15 Pro Max or Plus",
    "393x852": "iPhone 14/15/16 or Pro",
    "428x926": "iPhone 12/13 Pro Max or 14 Plus",
    "390x844": "iPhone 12/13/14",
    "375x812": "iPhone X/XS/11 Pro or mini",
    "414x896": "iPhone XR/11 or XS Max",
    "414x736": "iPhone 6/7/8 Plus",
    "375x667": "iPhone SE / 6/7/8",
  };
  return sizes[`${w}x${h}`] ?? "";
}

/** The graphics chip's name, as WebGL reports it, tidied up. */
export function graphicsChip(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return "";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const raw = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return tidyGpu(raw);
  } catch {
    return "";
  }
}

export function tidyGpu(raw: string): string {
  let s = raw.trim();
  // "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)"
  const metal = s.match(/Metal Renderer: ([^,)]+)/);
  if (metal) return metal[1].trim();
  // "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)"
  const angle = s.match(/^ANGLE \([^,]+, (.+?)(?:, [^,]+)?\)$/);
  if (angle) s = angle[1];
  s = s
    .replace(/\(0x[0-9a-f]+\)/gi, "")
    .replace(/Direct3D\S*|vs_\S+|ps_\S+|D3D\d+\S*/g, "")
    .replace(/OpenGL Engine|OpenGL ES.*$|\(TM\)|\(R\)/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s,]+$/, "")
    .trim();
  if (s === "Apple GPU") return "Apple GPU (Safari hides the model)";
  // Brave and some privacy settings hand back a made-up or generic name.
  if (!s || /^(Brave|Mozilla|WebKit|Google SwiftShader|Disabled)\b/i.test(s) || !/[\d]|Graphics|GPU|Radeon|GeForce|Adreno|Mali|PowerVR/i.test(s))
    return "Hidden by the browser";
  return s;
}

/** Graphics chips only found in phones and tablets. */
const MOBILE_GPU = /Adreno|Mali|PowerVR|Xclipse|Immortalis|Maleoon|Apple A\d/i;

/** Phones on "Desktop site" (and some tablets by default) claim to be a Linux
 *  PC, and iPads claim to be a Mac. The graphics chip, touch screen and
 *  screen size give them away; this puts the right device back. */
export function correctDevice(
  d: { device: string; browser: string },
  gpu: string,
  platform: string,
): { device: string; browser: string; fixedOs?: string } {
  const touch = navigator.maxTouchPoints > 1;
  const short = Math.min(screen.width, screen.height);
  const brave = (navigator as Navigator & { brave?: unknown }).brave !== undefined;
  const browser = brave ? d.browser.replace(/^Chrome/, "Brave") : d.browser;
  const androidHint = platform === "Android" || (MOBILE_GPU.test(gpu) && !/Windows Adreno|X1-/i.test(gpu));
  if (d.device === "Linux PC" && (androidHint || (touch && short < 900))) {
    return { device: short < 600 ? "Android phone" : "Android tablet", browser, fixedOs: "Android" };
  }
  if (d.device === "Mac" && touch) return { device: "iPad", browser, fixedOs: "iPadOS" };
  return { ...d, browser };
}

/** The IP address this browser reaches the desk from, and roughly where it is. */
async function whereAmI(): Promise<{ ip: string; location: string; isp: string } | null> {
  try {
    const res = await fetch("/api/whereami", { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const w = (await res.json()) as { ip?: string; city?: string; region?: string; country?: string; isp?: string };
    const location = [w.city, w.region, w.country].filter((v, i, a) => v && a.indexOf(v) === i).join(", ");
    return { ip: w.ip ?? "", location, isp: w.isp ?? "" };
  } catch {
    return null;
  }
}

type UaData = {
  platform?: string;
  mobile?: boolean;
  getHighEntropyValues?: (hints: string[]) => Promise<{ platformVersion?: string; model?: string }>;
};

/** The operating system with its version, and the device model where the
 *  browser shares it. Browsers never reveal the computer's own name. */
export async function deviceDetails(): Promise<{ os: string; model: string; platform: string }> {
  const ua = navigator.userAgent;
  let os = "";
  let model = "";
  const ios = ua.match(/(?:iPhone|iPad|iPod).*? OS (\d+)[_.](\d+)/);
  const android = ua.match(/Android (\d+(?:\.\d+)?)/);
  if (ios) os = `iOS ${ios[1]}.${ios[2]}`;
  else if (android) os = `Android ${android[1]}`;
  else if (/Macintosh|Mac OS X/.test(ua)) os = "macOS";
  else if (/Windows/.test(ua)) os = "Windows";
  else if (/CrOS/.test(ua)) os = "ChromeOS";
  else if (/Linux/.test(ua)) os = "Linux";
  const am = ua.match(/Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build|\))/i);
  if (am && am[1].trim() !== "K") model = am[1].trim();
  if (!model) model = appleModel(describeDevice(ua).device);

  // Chrome and Edge share more on request: the real OS version and phone model.
  const data = (navigator as Navigator & { userAgentData?: UaData }).userAgentData;
  const platform = data?.platform ?? "";
  if (platform === "Android" && !/Android/.test(os)) os = "Android";
  if (data?.getHighEntropyValues) {
    try {
      const v = await data.getHighEntropyValues(["platformVersion", "model"]);
      const major = parseInt(v.platformVersion?.split(".")[0] ?? "", 10);
      if (os === "macOS" && major) os = `macOS ${major}`;
      if (os === "Windows" && !Number.isNaN(major)) os = major >= 13 ? "Windows 11" : "Windows 10";
      if (os === "Android" && major) os = `Android ${major}`;
      if (v.model) model = v.model;
    } catch {
      /* not shared */
    }
  }
  return { os, model: friendlyModel(model), platform };
}

const keyFor = (uid: string) => `flybit_session_${uid}`;

function storedId(uid: string): string | null {
  try {
    return localStorage.getItem(keyFor(uid));
  } catch {
    return null;
  }
}

function storeId(uid: string, id: string | null) {
  try {
    if (id) localStorage.setItem(keyFor(uid), id);
    else localStorage.removeItem(keyFor(uid));
  } catch {
    /* private window: the session lasts this tab only */
  }
}

/** This browser's session id for the signed-in person, if any. */
export function currentSessionId(uid: string): string | null {
  return active?.uid === uid ? active.id : storedId(uid);
}

let active: { uid: string; id: string; stop: () => void } | null = null;
/** Set while a session is being registered, so a second profile update
 *  arriving meanwhile does not register the browser twice. */
let starting: string | null = null;

/** Called once someone is signed in and allowed in: registers this browser
 *  (or picks its session up again), keeps it fresh, and signs out the moment
 *  the session is ended elsewhere. */
export async function startSession(
  user: User,
  profile: Pick<UserProfile, "name" | "email">,
  onEnded: (by: string) => void,
): Promise<void> {
  if (active?.uid === user.uid || starting === user.uid) return;
  starting = user.uid;
  try {
    await register(user, profile, onEnded);
  } finally {
    starting = null;
  }
}

async function register(
  user: User,
  profile: Pick<UserProfile, "name" | "email">,
  onEnded: (by: string) => void,
): Promise<void> {
  active?.stop();
  active = null;
  const db = getDb();
  if (!db || typeof window === "undefined") return;

  const now = new Date().toISOString();
  let id = storedId(user.uid);
  try {
    const [{ platform, ...details }, where] = await Promise.all([deviceDetails(), whereAmI()]);
    const gpu = graphicsChip();
    const { fixedOs, ...described } = correctDevice(describeDevice(navigator.userAgent), gpu, platform);
    if (fixedOs && !details.os.startsWith(fixedOs)) details.os = fixedOs;
    if (!details.model && described.device === "iPad") details.model = appleModel("iPad");
    const extra = { gpu, ...(where ?? {}) };
    const existing = id ? await getDoc(doc(db, SESSIONS, id)) : null;
    if (id && existing?.exists() && !existing.data().revoked) {
      // Keep the description current: browsers update, and older sessions lack the details.
      await updateDoc(doc(db, SESSIONS, id), {
        lastSeen: now,
        email: profile.email || user.email || existing.data().email || "",
        ...described,
        ...details,
        ...extra,
      });
    } else {
      id = newId();
      const session: Omit<DeviceSession, "id"> = {
        uid: user.uid,
        name: profile.name || user.email || "",
        email: profile.email || user.email || "",
        ...described,
        ...details,
        ...extra,
        signedInAt: now,
        lastSeen: now,
      };
      await setDoc(doc(db, SESSIONS, id), session);
      storeId(user.uid, id);
    }
  } catch (err) {
    // Rules not published for sessions yet: the desk works, just untracked.
    console.warn("Could not record this device's session:", err);
    return;
  }

  const sessionId = id!;
  const ref = doc(db, SESSIONS, sessionId);
  const beat = () => void updateDoc(ref, { lastSeen: new Date().toISOString() }).catch(() => {});
  const timer = window.setInterval(beat, HEARTBEAT_MS);
  const onVisible = () => document.visibilityState === "visible" && beat();
  document.addEventListener("visibilitychange", onVisible);

  let ended = false;
  const stopWatch = onSnapshot(
    ref,
    (snap) => {
      if (ended) return;
      if (!snap.exists() || snap.data().revoked) {
        ended = true;
        const by = (snap.exists() && (snap.data().revokedBy as string)) || "another device";
        storeId(user.uid, null);
        void deleteDoc(ref).catch(() => {});
        try {
          sessionStorage.setItem(KICKED_KEY, by);
        } catch {
          /* message is a nicety */
        }
        onEnded(by);
      }
    },
    () => {},
  );

  active = {
    uid: user.uid,
    id: sessionId,
    stop: () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stopWatch();
    },
  };
}

/** Signing out by hand: this device's session goes away with it. */
export async function endOwnSession(): Promise<void> {
  if (!active) return;
  const { uid, id, stop } = active;
  stop();
  active = null;
  storeId(uid, null);
  const db = getDb();
  if (db) await deleteDoc(doc(db, SESSIONS, id)).catch(() => {});
}

/** Stop watching without ending (the account was signed out some other way). */
export function dropSession(): void {
  active?.stop();
  active = null;
}

/** Ends another session; that device signs out within moments. */
export async function revokeSession(id: string, by: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await updateDoc(doc(db, SESSIONS, id), { revoked: true, revokedBy: by });
}

/** Gives a device a name of its own; an empty name goes back to the browser and device. */
export async function renameSession(id: string, label: string): Promise<void> {
  const db = getDb();
  if (!db) return;
  await updateDoc(doc(db, SESSIONS, id), { label: label.trim().slice(0, 60) });
}

/** Who ended this browser's last session, for the sign-in screen. */
export function signedOutBy(): string | null {
  try {
    return sessionStorage.getItem(KICKED_KEY);
  } catch {
    return null;
  }
}

/** Shown once: forget it after the sign-in screen has shown it. */
export function clearSignedOutBy(): void {
  try {
    sessionStorage.removeItem(KICKED_KEY);
  } catch {
    /* nothing kept */
  }
}

/** Live sessions: one person's (uid), or everyone's for the super admin. */
export function watchSessions(
  uid: string | null,
  onSessions: (sessions: DeviceSession[]) => void,
  onError: (message: string) => void,
): () => void {
  const db = getDb();
  if (!db) return () => {};
  const source = uid ? query(collection(db, SESSIONS), where("uid", "==", uid)) : collection(db, SESSIONS);
  return onSnapshot(
    source,
    (snap) =>
      onSessions(
        snap.docs
          .map((d) => ({ ...(d.data() as Omit<DeviceSession, "id">), id: d.id }))
          .filter((s) => !s.revoked)
          .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
      ),
    (err) =>
      onError(
        (err as { code?: string }).code === "permission-denied"
          ? "Firestore refused to list devices. Publish the updated security rules (sessions)."
          : err.message,
      ),
  );
}
