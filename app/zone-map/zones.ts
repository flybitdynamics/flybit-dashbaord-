import type { Zone } from "@/app/lib/types";

export type CheckStatus = "checking" | "done" | "error";

export interface ZoneCheckItem {
  id: string;
  label: string;
  lat: number;
  lon: number;
  /** 0 checks the point alone; otherwise a ring of points this far out too, in metres. */
  radius: number;
  /** When it was checked. */
  checkedAt?: string;
  status: CheckStatus;
  zone?: Zone;
  details?: string[];
  /** How many of the sampled points fell in each zone. */
  counts?: Record<Zone, number>;
  failed?: number;
  error?: string;
  /** Which sampled points were in which zone, to draw them on the map. */
  samples?: Array<{ lat: number; lon: number; zone?: Zone }>;
}

export const ZONE_LOOK: Record<Zone, { label: string; color: string; badge: string; text: string }> = {
  red: { label: "Red zone", color: "#dc2626", badge: "bg-red-600 text-white", text: "Flying needs central government permission; not allowed without it." },
  yellow: { label: "Yellow zone", color: "#ca8a04", badge: "bg-yellow-400 text-neutral-900", text: "Flying needs permission from the air traffic control authority." },
  green: { label: "Green zone", color: "#16a34a", badge: "bg-emerald-600 text-white", text: "No restricted area on DigitalSky here (up to 400 ft / 120 m)." },
};

const RANK: Record<Zone, number> = { green: 0, yellow: 1, red: 2 };
export const worse = (a: Zone, b: Zone): Zone => (RANK[b] > RANK[a] ? b : a);

/** The points checked for an area: the centre, a ring at the radius, and a
 *  ring at half of it — 17 in all. */
export function samplePoints(lat: number, lon: number, radius: number): Array<{ lat: number; lon: number }> {
  const points = [{ lat, lon }];
  if (radius <= 0) return points;
  const mPerDegLat = 111_320;
  const mPerDegLon = 111_320 * Math.cos((lat * Math.PI) / 180);
  for (const [r, n, turn] of [[radius, 12, 0], [radius / 2, 4, Math.PI / 4]] as const) {
    for (let i = 0; i < n; i++) {
      const a = turn + (2 * Math.PI * i) / n;
      points.push({ lat: lat + (r * Math.cos(a)) / mPerDegLat, lon: lon + (r * Math.sin(a)) / mPerDegLon });
    }
  }
  return points;
}

/** Reads one line of the coordinates box: "23.0225, 72.5714", "23.0225 72.5714",
 *  or a name first, "Venue A: 23.0225, 72.5714". Google Maps links work too. */
export function parseLine(line: string): { label: string; lat: number; lon: number } | null {
  const text = line.trim();
  if (!text) return null;
  const at = text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ?? text.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  const m = at ?? text.match(/(-?\d{1,2}(?:\.\d+)?)\s*°?\s*[N]?\s*[,\s]\s*(-?\d{2,3}(?:\.\d+)?)\s*°?\s*[E]?\s*$/i);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const label = at ? "" : text.slice(0, m.index).replace(/[\s:,\-–]+$/, "").trim();
  return { label, lat, lon };
}
