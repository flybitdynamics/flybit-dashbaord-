export type Zone = "green" | "yellow" | "red";

/** Where a booking sits in the funnel. The main path is
 *  Inquiry → Confirmed → Completed → Closed. Lost is an inquiry that never
 *  converted; Cancelled is a confirmed show that was called off. */
export type ShowStatus = "inquiry" | "confirmed" | "completed" | "closed" | "lost" | "cancelled";
export type PermissionStatus = "na" | "applied" | "approved" | "rejected";
export type PaymentMode = "cash" | "upi" | "bank" | "cheque" | "other";
export type ClientType = "direct" | "b2b";
export type PilotStatus = "active" | "inactive";

/** One booking, from first inquiry to the day it is closed. */
/** A note to come back to a show at a set time. */
export interface ShowReminder {
  id: string;
  /** When it is due, as an ISO timestamp. */
  at: string;
  note: string;
  /** Ticked off: it no longer pops up for anyone. */
  done: boolean;
  createdBy: string;
  createdAt: string;
}

/** Reminders on a show that are not done, soonest first. */
export function openReminders(show: Pick<Show, "reminders">): ShowReminder[] {
  return (show.reminders ?? []).filter((r) => !r.done).sort((a, b) => a.at.localeCompare(b.at));
}

export interface Show {
  id: string;
  showStatus: ShowStatus;

  /* Who it is for, and who flies it. */
  clientId: string;
  /** Copied from the client record so lists and documents need no lookup.
   *  Rows from before clients were records carry only this. */
  client: string;
  contactName: string;
  contactPhone: string;
  pilotIds: string[];

  /* Where. `location` is the district or city — the MoCA letter prints it. */
  state: string;
  location: string;
  area: string;
  venueAddress: string;
  coordinates: string;
  zone: Zone;
  /** What the DigitalSky airspace map said for the coordinates, when it was
   *  asked. The zone above stays editable; this is the evidence. */
  zoneCheck?: ZoneCheck;
  /** The formation planned for this show in Maps (AeroGrid), if saved. */
  layout?: ShowLayout;
  /** Follow-ups set on the show; each one pops up in the desk when due. */
  reminders?: ShowReminder[];
  /** The show's own folder in Google Drive, once files have been uploaded. */
  driveFolder?: { id: string; url: string };
  /** Stamped on every save; older shows fall back to the activity log. */
  updatedAt?: string;

  /* When. */
  bookingDate: string;
  showDate: string;
  showStartTime: string;
  showEndTime: string;

  /* What. */
  droneCount: number;
  showAmount: number;
  commission: number;
  permission: PermissionStatus;
  notes: string;

  /* Legacy, read-only: from before contacts, pilots and clients were split
   * out. Shown as a fallback, never written by the form. */
  contact?: string;
  person?: string;
  b2b?: string;
}

/** How the quotation and invoice lists are ordered. */
export type ListSort = "updated" | "number";

/** When a record last changed: its own `updatedAt`, or for records saved
 *  before that stamp existed, the newest activity-log entry about it, or
 *  failing both, when it was made. ISO strings, so they sort as text. */
export function lastChangedAt(
  record: { id: string; updatedAt?: string; createdAt?: string },
  loggedAt: Map<string, string>,
): string {
  const stamps = [record.updatedAt, loggedAt.get(record.id), record.createdAt].filter(Boolean) as string[];
  return stamps.reduce((latest, stamp) => (stamp > latest ? stamp : latest), "");
}

/** The newest activity-log time for each record id. */
export function latestLogTimes(logs: AuditLog[]): Map<string, string> {
  const times = new Map<string, string>();
  for (const log of logs) {
    const seen = times.get(log.entityId);
    if (!seen || log.timestamp > seen) times.set(log.entityId, log.timestamp);
  }
  return times;
}

/** Newest change first. */
export function byLastChanged<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  records: T[],
  loggedAt: Map<string, string>,
): T[] {
  return [...records].sort((a, b) => lastChangedAt(b, loggedAt).localeCompare(lastChangedAt(a, loggedAt)));
}

/** A drone formation laid out in Maps (AeroGrid Pro) and saved to a show. */
export interface ShowLayout {
  /** The planner's map snapshot, saved to R2. */
  imageUrl: string;
  savedAt: string;
  center: { lat: number; lng: number };
  rows: number;
  cols: number;
  drones: number;
  spacingMeters: number;
  angleDeg: number;
  altitudeMeters: number;
  /** Formation footprint. */
  droneAreaSqM: number;
  /** Safety barricade around the formation and the pilot station. */
  barricadeFeet: number;
  barricadeWidthM: number;
  barricadeHeightM: number;
  barricadeAreaSqM: number;
  /** Where the pilot sits, e.g. "south, 5 m from the grid". */
  operator: string;
  /* The planner's own settings, so reopening the show in Maps puts the same
     layout back. Absent on layouts saved before they were kept. */
  droneLimit?: number | null;
  showOperator?: boolean;
  operatorSide?: string;
  operatorDistance?: number;
  operatorPosition?: { lat: number; lng: number } | null;
  includeOperatorInBarricade?: boolean;
  /** Text labels and arrows drawn on the map, as the planner keeps them. */
  textAnnotations?: Array<Record<string, unknown>>;
  arrowAnnotations?: Array<Record<string, unknown>>;
  measurePointA?: { lat: number; lng: number } | null;
  measurePointB?: { lat: number; lng: number } | null;
  tileLayerType?: string;
  zoom?: number | null;
}

/** One lookup on the DigitalSky airspace map (digitalsky.aai.aero). */
export interface ZoneCheck {
  zone: Zone;
  /** The coordinates that were looked up, as typed. */
  coordinates: string;
  /** The map at that point, saved to R2. Empty if the upload failed. */
  screenshotUrl: string;
  checkedAt: string;
  /** Each restricted area the point falls in, e.g. "Airport red — Indira Gandhi International". */
  details: string[];
}

/** Anyone who pays for a show — a direct customer or a B2B agency. */
export interface Client {
  id: string;
  name: string;
  type: ClientType;
  contactName: string;
  contactPhone: string;
  email: string;
  gstin: string;
  state: string;
  city: string;
  address: string;
  notes: string;
}

/** A remote pilot. The DGCA certificate is what Annexure 3 asks for. */
export interface Pilot {
  id: string;
  name: string;
  phone: string;
  email: string;
  /** DGCA Remote Pilot Certificate number. */
  rpcNumber: string;
  rpcValidUntil: string;
  qualification: string;
  status: PilotStatus;
  notes: string;
}

/** A place a show has been, remembered so the next booking can pick it. */
export interface Place {
  id: string;
  state: string;
  city: string;
  area: string;
}

/** One payment against a show. Mirrors the payment sheet — several rows
 *  can belong to the same booking, which is how part-payments are logged. */
export interface Payment {
  id: string;
  showId: string;
  amount: number;
  date: string;
  mode: PaymentMode;
  notes: string;
}

export type LogAction = "create" | "edit" | "delete" | "stage_change" | "payment" | "expense" | "user";

export interface AuditLog {
  id: string;
  timestamp: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  action: LogAction;
  entityType: "show" | "client" | "pilot" | "payment" | "expense" | "invoice" | "quotation" | "purchaseOrder" | "workOrder" | "inventory" | "zonePlan" | "user" | "settings";
  entityId: string;
  entityTitle: string;
  details: string;
}

/** Company details the permission documents are filled from. */
export interface Settings {
  companyName: string;
  companyShortName: string;
  companyAddress: string;
  companyAddressLine1: string;
  companyAddressLine2: string;
  companyEmail: string;
  companyPhone: string;
  /** Printed on the tax invoice under the address. */
  gstin: string;
  /* The quotation letterhead's own contact line. */
  letterheadEmail: string;
  website: string;
  /* Bank details, printed under the notes on every invoice. */
  bankAccountName: string;
  bankAccountNumber: string;
  bankName: string;
  bankIfsc: string;
  nodalPhone: string;
  signatoryName: string;
  signatoryTitle: string;
  coordinatorName: string;
  coordinatorPhone: string;
  pilotName: string;
  pilotQualification: string;
  previousPermissionNo: string;
  uin: string;
  maxHeight: string;
  operatingRadius: string;
  operatingTime: string;
  weather: string;
  operationType: string;
  /** Drones in the fleet ready to fly. Shows that need more are flagged on
   *  the Shows page. 0 means it hasn't been set. */
  dronesAvailable: number;
}

/** Straight out of the current permission documents. */
export const DEFAULT_SETTINGS: Settings = {
  companyName: "Flybit Dynamics Private Limited",
  companyShortName: "Flybit Dynamics Pvt. Ltd.",
  companyAddress: "511, Satyamev Eminence, Science City Rd, Sola, Ahmedabad, 380006",
  companyAddressLine1: "511, Satyamev Eminence, Sola, Science City Road,",
  companyAddressLine2: "Ahmedabad, Gujarat - 380060",
  companyEmail: "flybitdynamics@gmail.com",
  companyPhone: "+91 92274 28262",
  gstin: "24AAGCF1802L1ZU",
  letterheadEmail: "info@flybitdynamics.com",
  website: "www.flybitdynamics.com",
  bankAccountName: "FLYBIT DYNAMICS PVT LTD",
  // Fill this in — it is the one bank value the invoice does not know yet.
  bankAccountNumber: "5020 0120 9009 90",
  bankName: "HDFC Bank",
  bankIfsc: "HDFC0000049",
  nodalPhone: "+91 9227428262",
  signatoryName: "Vivekkumar Patel",
  signatoryTitle: "Director",
  coordinatorName: "Vivekkumar Patel",
  coordinatorPhone: "+91 92274 28262",
  pilotName: "Shivam Patel",
  pilotQualification: "Technical Head",
  previousPermissionNo: "AV-22031/106/2025-SDIT-MOCA",
  uin: "Mentioned in PDF",
  maxHeight: "120",
  operatingRadius: "200",
  operatingTime: "15-20 mins",
  weather: "Normal",
  operationType: "VLOS",
  dronesAvailable: 0,
};

/* Zone is a fact about the venue's airspace on the DGCA map, not a status
   of your paperwork. Under the Drone Rules 2021: green needs no permission,
   yellow needs ATC clearance, red needs Central Government approval. */
export const ZONES: Record<Zone, { label: string; hint: string }> = {
  green: { label: "Green", hint: "No permission needed, up to 120 m" },
  yellow: { label: "Yellow", hint: "Controlled airspace — ATC permission needed" },
  red: { label: "Red", hint: "Central Government permission needed" },
};

export const SHOW_STATUSES: Record<ShowStatus, string> = {
  inquiry: "Inquiry",
  confirmed: "Confirmed",
  completed: "Completed",
  closed: "Closed",
  lost: "Lost",
  cancelled: "Cancelled",
};

export const STAGE_HINTS: Record<ShowStatus, string> = {
  inquiry: "A lead — not booked yet",
  confirmed: "Booked; the show is coming up",
  completed: "Flown; waiting to be settled",
  closed: "Paid and done",
  lost: "An inquiry that did not convert",
  cancelled: "Confirmed, then called off",
};

/** The main path, in order. Lost and Cancelled are exits from it. */
export const PIPELINE: ShowStatus[] = ["inquiry", "confirmed", "completed", "closed"];

/** Counts as business: money is owed on it or has been earned from it. */
export function isBooked(show: Pick<Show, "showStatus">): boolean {
  return (
    show.showStatus === "confirmed" ||
    show.showStatus === "completed" ||
    show.showStatus === "closed"
  );
}

/** Still needs someone's attention — not closed, lost or cancelled. */
export function isOpen(show: Pick<Show, "showStatus">): boolean {
  return (
    show.showStatus === "inquiry" ||
    show.showStatus === "confirmed" ||
    show.showStatus === "completed"
  );
}

/** Older rows used a three-value status. */
const LEGACY_STATUS: Record<string, ShowStatus> = { upcoming: "confirmed" };

export const CLIENT_TYPES: Record<ClientType, string> = {
  direct: "Direct",
  b2b: "B2B",
};

export const PERMISSION_STATUSES: Record<PermissionStatus, string> = {
  na: "NA",
  applied: "Applied",
  approved: "Approved",
  rejected: "Rejected",
};

export const PAYMENT_MODES: Record<PaymentMode, string> = {
  cash: "Cash",
  upi: "UPI",
  bank: "Bank transfer",
  cheque: "Cheque",
  other: "Other",
};

/** The pilot on most shows; pre-selected on a new booking if that pilot
 *  exists. */
export const DEFAULT_PERSON = "Jehan Patel";

/** Most shows are in Gujarat, so a new booking starts there. */
export const DEFAULT_STATE = "Gujarat";

export const INDIAN_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland",
  "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
  "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];

export function emptyShow(): Omit<Show, "id"> {
  return {
    showStatus: "inquiry",
    clientId: "",
    client: "",
    contactName: "",
    contactPhone: "",
    pilotIds: [],
    state: DEFAULT_STATE,
    location: "",
    area: "",
    venueAddress: "",
    coordinates: "",
    zone: "yellow",
    bookingDate: todayISO(),
    showDate: todayISO(),
    showStartTime: "20:00",
    showEndTime: "21:00",
    droneCount: 0,
    showAmount: 0,
    commission: 0,
    permission: "na",
    notes: "",
  };
}

/** Read a stored show whatever version wrote it: fills fields added since,
 *  and maps the old status and single contact string forward. */
/** "21.704, 72.998" → [21.704, 72.998], or null if it is not a point in India. */
export function parseCoordinates(text: string): [number, number] | null {
  const parts = text.split(/[,\s]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) return null;
  const [lat, lon] = parts;
  if (lat < 6 || lat > 38 || lon < 68 || lon > 98) return null;
  return [lat, lon];
}

export function normalizeShow(id: string, raw: Record<string, unknown>): Show {
  const base = emptyShow();
  const merged = { ...base, ...raw } as Show & { showStatus: string };
  const rawStatus = String(raw.showStatus ?? "");
  const showStatus: ShowStatus =
    LEGACY_STATUS[rawStatus] ??
    (rawStatus in SHOW_STATUSES ? (rawStatus as ShowStatus) : "inquiry");

  return {
    ...merged,
    id,
    showStatus,
    pilotIds: Array.isArray(raw.pilotIds) ? (raw.pilotIds as string[]) : [],
    // The old single field nearly always held a phone number.
    contactPhone: String(raw.contactPhone ?? "") || String(raw.contact ?? ""),
    contactName: String(raw.contactName ?? ""),
    state: raw.state === undefined ? "" : String(raw.state),
    area: String(raw.area ?? ""),
    clientId: String(raw.clientId ?? ""),
  };
}

export function emptyClient(): Omit<Client, "id"> {
  return {
    name: "",
    type: "direct",
    contactName: "",
    contactPhone: "",
    email: "",
    gstin: "",
    state: DEFAULT_STATE,
    city: "",
    address: "",
    notes: "",
  };
}

export function emptyPilot(): Omit<Pilot, "id"> {
  return {
    name: "",
    phone: "",
    email: "",
    rpcNumber: "",
    rpcValidUntil: "",
    qualification: "",
    status: "active",
    notes: "",
  };
}

export function emptyPayment(showId: string): Omit<Payment, "id"> {
  return { showId, amount: 0, date: todayISO(), mode: "cash", notes: "" };
}

/** Stable id for a place, so saving the same one twice does not duplicate it. */
export function placeId(state: string, city: string, area: string): string {
  const slug = (v: string) =>
    v.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return [slug(state) || "x", slug(city) || "x", slug(area) || "x"].join("__");
}

/** "Satellite, Ahmedabad, Gujarat" */
export function placeLabel(show: Pick<Show, "area" | "location" | "state">): string {
  return [show.area, show.location, show.state].filter((v) => v && v.trim()).join(", ");
}

/** "Meera Patel · 98250 00114", falling back to the old single field. */
export function contactLabel(
  show: Pick<Show, "contactName" | "contactPhone"> & { contact?: string },
): string {
  const bits = [show.contactName, show.contactPhone].filter((v) => v && v.trim());
  return bits.length ? bits.join(" · ") : show.contact || "";
}

export type CertificateState = "valid" | "expiring" | "expired" | "missing";

/** Expiring means within 30 days — enough notice to renew before a show. */
export function certificateState(pilot: Pick<Pilot, "rpcValidUntil">): CertificateState {
  if (!pilot.rpcValidUntil) return "missing";
  const days = daysAway(pilot.rpcValidUntil);
  if (days === null) return "missing";
  if (days < 0) return "expired";
  if (days <= 30) return "expiring";
  return "valid";
}

/* ---------------- money ---------------- */

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const inrPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole rupees show as ₹5,00,000; amounts with paise as ₹345.34 or ₹345.50. */
export function formatMoney(value: number): string {
  const v = Math.round((value || 0) * 100) / 100;
  return Number.isInteger(v) ? inr.format(v) : inrPaise.format(v);
}

/** Short form for summary tiles: ₹8.5 L, ₹1.2 Cr */
export function formatCompactMoney(value: number): string {
  if (!value) return "₹0";
  if (value >= 1e7) return `₹${(value / 1e7).toFixed(value % 1e7 === 0 ? 0 : 1)} Cr`;
  if (value >= 1e5) return `₹${(value / 1e5).toFixed(value % 1e5 === 0 ? 0 : 1)} L`;
  return inr.format(value);
}

export function formatNumber(value: number): string {
  return (value || 0).toLocaleString("en-IN");
}

/* ---------------- dates ---------------- */

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function todayISO(): string {
  return toISO(new Date());
}

export function toISO(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

function parts(iso: string): { y: number; m: number; d: number } | null {
  const bits = iso?.split("-");
  if (!bits || bits.length !== 3) return null;
  const [y, m, d] = bits.map(Number);
  if (!y || !m || !d) return null;
  return { y, m, d };
}

/** "25 SEP 2026" — the form the desk shows dates in. */
export function formatDate(iso: string): string {
  const p = parts(iso);
  if (!p) return "—";
  return `${String(p.d).padStart(2, "0")} ${MONTHS_SHORT[p.m - 1].toUpperCase()} ${p.y}`;
}

/** "27th Aug, 2026" — the form the annexures use. */
export function formatDateOrdinal(iso: string): string {
  const p = parts(iso);
  if (!p) return "";
  return `${p.d}${ordinal(p.d)} ${MONTHS_SHORT[p.m - 1]}, ${p.y}`;
}

/** "7th September, 2026" — the form the letters use. */
export function formatDateLetter(iso: string): string {
  const p = parts(iso);
  if (!p) return "";
  return `${p.d}${ordinal(p.d)} ${MONTHS_LONG[p.m - 1]}, ${p.y}`;
}

/** "07-Sep-2026" — the form Annexure 2 uses. */
export function formatDateDashed(iso: string): string {
  const p = parts(iso);
  if (!p) return "";
  return `${String(p.d).padStart(2, "0")}-${MONTHS_SHORT[p.m - 1]}-${p.y}`;
}

function ordinal(day: number): string {
  if (day > 3 && day < 21) return "th";
  return ["th", "st", "nd", "rd"][day % 10] ?? "th";
}

export function formatTime(time: string): string {
  const bits = time?.split(":");
  if (!bits || bits.length < 2) return "";
  const hours = Number(bits[0]);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${bits[1]} ${suffix}`;
}

/** Whole days from today to the show date. Negative means it has passed. */
export function daysAway(iso: string): number | null {
  const p = parts(iso);
  if (!p) return null;
  const date = new Date(p.y, p.m - 1, p.d);
  date.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((date.getTime() - today.getTime()) / 86_400_000);
}

export function countdownLabel(iso: string): string {
  const days = daysAway(iso);
  if (days === null) return "Date TBC";
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days < 0) return `${Math.abs(days)} days ago`;
  return `in ${days} days`;
}

/* ---------------- payments ---------------- */

export function receivedFor(showId: string, payments: Payment[]): number {
  return payments
    .filter((p) => p.showId === showId)
    .reduce((sum, p) => sum + (p.amount || 0), 0);
}

export function pendingFor(show: Show, payments: Payment[]): number {
  if (!isBooked(show)) return 0;
  return Math.max(0, (show.showAmount || 0) - receivedFor(show.id, payments));
}

export type PaymentState = "paid" | "partial" | "pending";

export function paymentStateOf(show: Show, payments: Payment[]): PaymentState {
  const received = receivedFor(show.id, payments);
  if (show.showAmount > 0 && received >= show.showAmount) return "paid";
  if (received > 0) return "partial";
  return "pending";
}

export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  paid: "Paid",
  partial: "Part paid",
  pending: "Payment pending",
};

/** A booked show that has flown with money still outstanding. Inquiries
 *  owe nothing, so they are never overdue. */
export function isOverdue(show: Show, payments: Payment[]): boolean {
  const days = daysAway(show.showDate);
  return isBooked(show) && pendingFor(show, payments) > 0 && days !== null && days < 0;
}

/** A confirmed, upcoming show whose airspace needs a permission we do not
 *  have yet. Green-zone shows need none, so they never raise a flag. */
export function needsClearance(show: Show): boolean {
  const days = daysAway(show.showDate);
  if (show.showStatus !== "confirmed") return false;
  if (days === null || days < 0) return false;
  if (show.zone === "green") return false;
  return show.permission !== "approved";
}
