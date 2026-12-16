import "server-only";

import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import sharp from "sharp";
import { lookUpZone } from "./digitalsky";
import { download } from "./zone-map";
import { landAt, type Venue } from "./places-nearby";

/* Finds green-zone spots near a place where a show could fly: open ground
 * with no red or yellow zone within the show's clearance, inside the range
 * asked for. DigitalSky's zone shapes are drawn into a mask, the distance
 * from every pixel to the nearest restricted area is worked out, and the
 * closest spots with enough room are picked, spread apart. Each pick is then
 * confirmed with DigitalSky's own lookup, so the shapes only guide the search. */

const ZONE_TILES = "https://digitalsky.aai.aero/maps/dataserver_5000";
const SOURCES = ["airport_red", "airport_yellow_5_8", "airport_yellow_8_12", "ib_25", "red_zones", "tem_red_zones"];
const TILE = 256;

export interface GreenSpot {
  lat: number;
  lon: number;
  /** Straight-line distance from the searched place. */
  distanceKm: number;
  /** Which way it is, e.g. "NE". */
  direction: string;
  /** How far the nearest red or yellow zone is from this spot (by the shapes). */
  openRadiusM: number;
  /** DigitalSky agreed: every spot checked around it is green. */
  verified: boolean;
  /** Set when DigitalSky disagreed or did not answer. */
  note?: string;
  /** What the ground is, e.g. "Farmland", and the named place there. */
  land?: string;
  place?: string;
  /** Venues within a few hundred metres, e.g. "Baabul Baugh Party Plot (Wedding venue, 240 m)". */
  around?: string[];
}

/** A venue (party plot, ground…) that sits in a green zone. */
export interface GreenVenue extends Venue {
  distanceKm: number;
  direction: string;
  openRadiusM: number;
  verified: boolean;
}

export interface NearbyResult {
  centreGreen: boolean;
  /** How much of the searched circle is green, 0–100. */
  greenShare: number;
  spots: GreenSpot[];
  /** Venues inside the range whose ground is green, nearest first. */
  venues: GreenVenue[];
  /** How many venues were looked at, green or not. */
  venuesChecked: number;
}

const tileCache = new Map<string, Buffer>();

async function vectorTile(source: string, z: number, x: number, y: number): Promise<Buffer | null> {
  const key = `${source}/${z}/${x}/${y}`;
  const hit = tileCache.get(key);
  if (hit) return hit;
  try {
    const buf = await download(`${ZONE_TILES}/${key}`);
    if (tileCache.size > 4000) tileCache.delete(tileCache.keys().next().value as string);
    tileCache.set(key, buf);
    return buf;
  } catch {
    return null;
  }
}

function worldPixel(lat: number, lon: number, zoom: number): [number, number] {
  const scale = TILE * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * scale, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale];
}

function fromPixel(x: number, y: number, zoom: number): [number, number] {
  const scale = TILE * 2 ** zoom;
  const lon = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lat, lon];
}

function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function direction(from: [number, number], to: [number, number]): string {
  const y = Math.sin(((to[1] - from[1]) * Math.PI) / 180) * Math.cos((to[0] * Math.PI) / 180);
  const x =
    Math.cos((from[0] * Math.PI) / 180) * Math.sin((to[0] * Math.PI) / 180) -
    Math.sin((from[0] * Math.PI) / 180) * Math.cos((to[0] * Math.PI) / 180) * Math.cos(((to[1] - from[1]) * Math.PI) / 180);
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
}

/** A point `m` metres from (lat, lon) towards `bearing` degrees. */
function offset(lat: number, lon: number, m: number, bearing: number): { lat: number; lon: number } {
  const a = (bearing * Math.PI) / 180;
  return {
    lat: lat + (m * Math.cos(a)) / 111_320,
    lon: lon + (m * Math.sin(a)) / (111_320 * Math.cos((lat * Math.PI) / 180)),
  };
}

export async function findGreenNearby(
  lat: number,
  lon: number,
  rangeKm: number,
  clearanceM: number,
  venueList: Venue[] = [],
): Promise<NearbyResult> {
  const range = Math.min(Math.max(rangeKm, 0.5), 20);
  const clearance = Math.min(Math.max(clearanceM, 50), 1000);
  // Coarser for a wide search, so the number of zone tiles stays small.
  const zoom = range <= 4 ? 13 : range <= 10 ? 12 : 11;
  const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const rangePx = (range * 1000) / mpp;
  const clearPx = clearance / mpp;
  const pad = Math.ceil(clearPx) + 4;
  const [cx, cy] = worldPixel(lat, lon, zoom);
  const left = Math.floor(cx - rangePx - pad);
  const top = Math.floor(cy - rangePx - pad);
  const size = Math.ceil(2 * (rangePx + pad));

  // Draw every restricted area into one mask.
  const tiles: Array<[number, number]> = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + size - 1) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + size - 1) / TILE); y++) tiles.push([x, y]);
  const jobs = SOURCES.flatMap((source) => tiles.map(([x, y]) => ({ source, x, y })));
  const paths: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { source, x, y } = jobs[next++];
      const buf = await vectorTile(source, zoom, x, y);
      const layer = buf?.length ? new VectorTile(new PbfReader(buf)).layers.default : undefined;
      if (!layer) continue;
      const unit = TILE / layer.extent;
      const ox = x * TILE - left;
      const oy = y * TILE - top;
      let d = "";
      for (let f = 0; f < layer.length; f++) {
        const feature = layer.feature(f);
        if (feature.type !== 3) continue;
        for (const ring of feature.loadGeometry())
          d += ring.map((p, k) => `${k ? "L" : "M"}${(ox + p.x * unit).toFixed(1)} ${(oy + p.y * unit).toFixed(1)}`).join("") + "Z";
      }
      if (d) paths.push(d);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  const blocked = new Uint8Array(size * size);
  if (paths.length) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${paths
      .map((d) => `<path d="${d}" fill="#000" stroke="#000" stroke-width="1"/>`)
      .join("")}</svg>`;
    const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < size * size; i++) blocked[i] = data[i * info.channels + 3] > 40 ? 1 : 0;
  }

  // Distance (chamfer 3-4, so ÷3 = pixels) from every pixel to the nearest restricted one.
  const BIG = 1e9;
  const dist = new Float64Array(size * size);
  for (let i = 0; i < dist.length; i++) dist[i] = blocked[i] ? 0 : BIG;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (!dist[i]) continue;
      let v = dist[i];
      if (x > 0) v = Math.min(v, dist[i - 1] + 3);
      if (y > 0) {
        v = Math.min(v, dist[i - size] + 3);
        if (x > 0) v = Math.min(v, dist[i - size - 1] + 4);
        if (x < size - 1) v = Math.min(v, dist[i - size + 1] + 4);
      }
      dist[i] = v;
    }
  for (let y = size - 1; y >= 0; y--)
    for (let x = size - 1; x >= 0; x--) {
      const i = y * size + x;
      if (!dist[i]) continue;
      let v = dist[i];
      if (x < size - 1) v = Math.min(v, dist[i + 1] + 3);
      if (y < size - 1) {
        v = Math.min(v, dist[i + size] + 3);
        if (x < size - 1) v = Math.min(v, dist[i + size + 1] + 4);
        if (x > 0) v = Math.min(v, dist[i + size - 1] + 4);
      }
      dist[i] = v;
    }
  const open = (x: number, y: number) => dist[y * size + x] / 3; // pixels to the nearest zone

  const ccx = Math.round(cx - left);
  const ccy = Math.round(cy - top);
  const centreGreen = open(ccx, ccy) >= clearPx;

  // Candidate spots on a grid inside the range, with room for the show.
  const step = Math.max(1, Math.round(Math.min(clearPx, rangePx / 30)));
  const found: Array<{ x: number; y: number; d: number; room: number }> = [];
  let inside = 0;
  let greenCount = 0;
  for (let y = 0; y < size; y += step)
    for (let x = 0; x < size; x += step) {
      const d = Math.hypot(x - ccx, y - ccy);
      if (d > rangePx) continue;
      inside++;
      const room = open(x, y);
      if (room >= 1) greenCount++;
      if (room >= clearPx) found.push({ x, y, d, room });
    }
  // Nearest first, but spread out so the picks are real alternatives.
  found.sort((a, b) => a.d - b.d || b.room - a.room);
  const apart = Math.max(clearPx * 2.5, rangePx / 5);
  const picks: typeof found = [];
  for (const f of found) {
    if (picks.every((p) => Math.hypot(p.x - f.x, p.y - f.y) >= apart)) picks.push(f);
    if (picks.length >= 8) break;
  }

  // Confirm each pick on DigitalSky: its centre and four spots at the clearance.
  const spots: GreenSpot[] = await Promise.all(
    picks.map(async (p) => {
      const [plat, plon] = fromPixel(p.x + left, p.y + top, zoom);
      const checks = [{ lat: plat, lon: plon }, ...[0, 90, 180, 270].map((b) => offset(plat, plon, clearance, b))];
      const answers = await Promise.all(checks.map((c) => lookUpZone(c.lat, c.lon).catch(() => null)));
      const failed = answers.filter((a) => !a).length;
      const bad = answers.find((a) => a && a.zone !== "green");
      return {
        lat: Number(plat.toFixed(6)),
        lon: Number(plon.toFixed(6)),
        distanceKm: Number(haversineKm([lat, lon], [plat, plon]).toFixed(2)),
        direction: direction([lat, lon], [plat, plon]),
        openRadiusM: Math.round(p.room * mpp),
        verified: !bad && failed === 0,
        note: bad ? `DigitalSky says ${bad.zone}: ${bad.details[0] ?? ""}`.trim() : failed ? "DigitalSky did not answer for every spot." : undefined,
      };
    }),
  );

  // Venues: green where they stand, with some open ground around them.
  const venueRoom = Math.min(clearance, 150);
  const inRange = venueList
    .map((v) => {
      const [vx, vy] = worldPixel(v.lat, v.lon, zoom);
      const x = Math.round(vx - left);
      const y = Math.round(vy - top);
      const km = haversineKm([lat, lon], [v.lat, v.lon]);
      if (km > range || x < 0 || y < 0 || x >= size || y >= size) return null;
      return { v, km, room: open(x, y) * mpp };
    })
    .filter((c): c is { v: Venue; km: number; room: number } => !!c && c.room >= venueRoom)
    .sort((a, b) => a.km - b.km)
    .slice(0, 10);
  const venues: GreenVenue[] = (
    await Promise.all(
      inRange.map(async ({ v, km, room }) => {
        const checks = [{ lat: v.lat, lon: v.lon }, ...[0, 90, 180, 270].map((b) => offset(v.lat, v.lon, 100, b))];
        const answers = await Promise.all(checks.map((c) => lookUpZone(c.lat, c.lon).catch(() => null)));
        if (answers.some((a) => a && a.zone !== "green")) return null;
        return {
          ...v,
          distanceKm: Number(km.toFixed(2)),
          direction: direction([lat, lon], [v.lat, v.lon]),
          openRadiusM: Math.round(room),
          verified: answers.every((a) => !!a),
        };
      }),
    )
  ).filter((v): v is GreenVenue => !!v);

  // What is at each open-ground spot, and which venues are close to it.
  const kept = spots
    .sort((a, b) => Number(!!b.verified) - Number(!!a.verified) || a.distanceKm - b.distanceKm)
    .filter((s) => !s.note?.startsWith("DigitalSky says"))
    .slice(0, 6);
  await Promise.all(
    kept.map(async (s) => {
      const { land, place } = await landAt(s.lat, s.lon);
      s.land = land || undefined;
      s.place = place || undefined;
      s.around = venueList
        .map((v) => ({ v, m: haversineKm([s.lat, s.lon], [v.lat, v.lon]) * 1000 }))
        .filter((x) => x.m <= Math.max(600, clearance * 2))
        .sort((a, b) => a.m - b.m)
        .slice(0, 3)
        .map(({ v, m }) => `${v.name}${v.kind ? ` (${v.kind}` : " ("}${v.kind ? ", " : ""}${Math.round(m)} m)`);
    }),
  );

  return {
    venues,
    venuesChecked: venueList.length,
    centreGreen,
    greenShare: inside ? Math.round((greenCount / inside) * 100) : 0,
    // DigitalSky has the last word: spots it called red or yellow are dropped.
    spots: kept,
  };
}
