import { hourCells, weatherNote, weatherSummary, weatherTiles, type WeatherResult } from "./weather";
import "server-only";

import https from "node:https";
import path from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import sharp from "sharp";
import type { Zone } from "./types";

/** Draws the evidence image for a zone check: an OpenStreetMap view around
 *  the takeoff point, DigitalSky's own zone shapes over it in the colours its
 *  map uses, a pin, and a caption saying what DigitalSky answered. Built from
 *  map tiles with sharp, so the server needs no browser. */

const WIDTH = 960;
const HEIGHT = 600;
const CAPTION = 132;
/** Zoom 15 is about 4 m a pixel in India — the image spans 3–4 km, enough to
 *  see the venue and what is around it. */
const ZOOM = 15;
/** Esri's satellite imagery, for a satellite view of the venue. */
const SATELLITE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SATELLITE_ATTRIBUTION = "Imagery © Esri, Maxar, Earthstar Geographics";
const TILE = 256;
/** Any XYZ raster tile server works; set MAP_TILE_URL (with {z}, {x}, {y})
 *  and MAP_TILE_ATTRIBUTION to use another. OpenStreetMap's own server
 *  renders uncached tiles on demand, so a first look at a new area can take
 *  a while — hence the long wait per tile. */
const TILE_URL = process.env.MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION = process.env.MAP_TILE_ATTRIBUTION || "Map © OpenStreetMap contributors";
const TILE_TIMEOUT = 20_000;
/** Tile servers ask apps to name themselves and keep connections few. */
const USER_AGENT = "FlyBit-Dashboard/1.0 (drone show zone check)";
const tileAgent = new https.Agent({ keepAlive: true, maxSockets: 4, family: 4 });

/** DigitalSky's zone shapes, as vector tiles from the server its map draws
 *  from. Zoom 13 needs only a few tiles for the whole image and still places
 *  edges to about a pixel. */
const ZONE_TILES = "https://digitalsky.aai.aero/maps/dataserver_5000";
const ZONE_ZOOM = 13;

/** The DigitalSky map's own layers, in its drawing order and with its paint:
 *  every state is tinted green, then the restricted areas go over it at 50%,
 *  then their outlines. Widths are the map's at zoom 15. */
const ZONE_LAYERS: Array<{ source: string; fill?: string; line?: string; width?: number }> = [
  { source: "state", line: "#000000", width: 5 },
  { source: "state", fill: "rgb(193, 229, 153)" },
  { source: "subdistrict", line: "#a9a9a9", width: 5 },
  { source: "airport_red", fill: "rgb(255, 0, 0)" },
  { source: "airport_yellow_5_8", fill: "rgb(255, 255, 0)" },
  { source: "airport_yellow_8_12", fill: "rgb(255, 255, 0)" },
  { source: "ib_25", fill: "rgb(255, 0, 0)" },
  { source: "red_zones", fill: "rgb(255, 0, 0)" },
  { source: "tem_red_zones", fill: "rgb(255, 0, 0)" },
  { source: "airport_red", line: "#000000", width: 1 },
  { source: "airport_yellow_5_8", line: "#000000", width: 1 },
  { source: "airport_yellow_8_12", line: "#000000", width: 1 },
  { source: "ib_25", line: "#000000", width: 1 },
  { source: "red_zones", line: "#000000", width: 1 },
  { source: "tem_red_zones", line: "#000000", width: 1 },
];

const FONT_FILE = path.join(process.cwd(), "assets", "fonts", "Geist-Regular.ttf");

const ZONE_STYLE: Record<Zone, { fill: string; label: string }> = {
  green: { fill: "#10b981", label: "GREEN ZONE" },
  yellow: { fill: "#f59e0b", label: "YELLOW ZONE" },
  red: { fill: "#ef4444", label: "RED ZONE" },
};

export interface ZoneMapInput {
  lat: number;
  lon: number;
  zone: Zone;
  details: string[];
  checkedAt: Date;
  /** A name for the place, shown as the heading. */
  label?: string;
  /** For an area check: how far around the point was checked, in metres… */
  radius?: number;
  /** …and each spot checked, drawn as a coloured dot. */
  samples?: Array<{ lat: number; lon: number; zone?: Zone }>;
  /** Street map (default) or satellite imagery underneath. */
  base?: "street" | "satellite";
  /** The event this check is for, printed in a band under the caption. */
  event?: ZoneEvent;
}

export interface ZoneEvent {
  client?: string;
  /** e.g. "Sat, 20 Dec 2026, 8:00 pm" */
  when?: string;
  weather?: { level: "good" | "caution" | "no"; label: string; line: string; note?: string };
  /** The full weather, drawn like the Zone Map's weather card. */
  forecast?: WeatherResult;
}

const WHO_BAND = 44;
const VERDICT_STYLE = {
  good: { bg: "#059669", fg: "#ffffff" },
  caution: { bg: "#facc15", fg: "#171717" },
  no: { bg: "#dc2626", fg: "#ffffff" },
};

/** Height of the weather card under the caption. */
function weatherHeight(w: WeatherResult): number {
  return 16 + 22 + 64 + (weatherNote(w) ? 46 : 0) + 12 + 62 + 30 + 4 * 24 + 6;
}

/** Close enough to see the venue, far enough to fit the whole checked area. */
function zoomFor(radius = 0): number {
  if (radius > 1200) return 13;
  if (radius > 600) return 14;
  if (radius > 0 && radius <= 300) return 16; // a small area, closer in
  return ZOOM;
}

/** Web Mercator: where a point sits, in pixels, on the whole world at `zoom`. */
function worldPixel(lat: number, lon: number, zoom: number): [number, number] {
  const scale = TILE * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return [x, y];
}

/** Over IPv4 (see the agent): tile servers publish IPv6 addresses first,
 *  and on a network without an IPv6 route Node waits on those until it
 *  times out. */
export function download(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { agent: tileAgent, headers: { "User-Agent": USER_AGENT }, timeout: TILE_TIMEOUT },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`${url} answered ${res.statusCode}.`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error(`${url} timed out.`)));
    req.on("error", reject);
  });
}

/** The zone layers over the map, as SVG the size of the map area. Each tile's
 *  shapes are clipped to that tile, so the edges a tile server adds where it
 *  cuts a shape never show as lines. */
async function zoneOverlay(left: number, top: number, width: number, height: number, zoom = ZOOM, tint = true): Promise<string> {
  const scale = TILE * 2 ** (zoom - ZONE_ZOOM); // one zone tile, in image pixels
  const tiles: Array<{ x: number; y: number }> = [];
  for (let x = Math.floor(left / scale); x <= Math.floor((left + width - 1) / scale); x++) {
    for (let y = Math.floor(top / scale); y <= Math.floor((top + height - 1) / scale); y++) tiles.push({ x, y });
  }

  const sources = Array.from(new Set(ZONE_LAYERS.map((layer) => layer.source)));
  const shapes = new Map<string, string[]>(); // source → one SVG path per tile, already clipped
  await Promise.all(
    sources.flatMap((source) =>
      tiles.map(async ({ x, y }, i) => {
        let buffer: Buffer;
        try {
          buffer = await download(`${ZONE_TILES}/${source}/${ZONE_ZOOM}/${x}/${y}`);
        } catch (err) {
          console.warn("Zone tile failed:", err instanceof Error ? err.message : err);
          return;
        }
        const layer = buffer.length ? new VectorTile(new PbfReader(buffer)).layers.default : undefined;
        if (!layer) return;
        const unit = scale / layer.extent;
        const ox = x * scale - left;
        const oy = y * scale - top;
        let d = "";
        for (let f = 0; f < layer.length; f++) {
          const feature = layer.feature(f);
          if (feature.type !== 3) continue; // polygons only
          for (const ring of feature.loadGeometry()) {
            d += ring
              .map((p, k) => `${k ? "L" : "M"}${(ox + p.x * unit).toFixed(1)} ${(oy + p.y * unit).toFixed(1)}`)
              .join("") + "Z";
          }
        }
        if (!d) return;
        const list = shapes.get(source) ?? [];
        list[i] = d;
        shapes.set(source, list);
      }),
    ),
  );

  const clips = tiles
    .map(({ x, y }, i) => `<clipPath id="t${i}"><rect x="${x * scale - left}" y="${y * scale - top}" width="${scale}" height="${scale}"/></clipPath>`)
    .join("");
  // Over satellite imagery the all-over green state tint only hides the ground.
  const drawn = ZONE_LAYERS.filter((layer) => tint || !(layer.source === "state" && layer.fill)).flatMap((layer) =>
    (shapes.get(layer.source) ?? []).flatMap((d, i) =>
      d
        ? [
            layer.fill
              ? `<path clip-path="url(#t${i})" d="${d}" fill="${layer.fill}" fill-opacity="0.5"/>`
              : `<path clip-path="url(#t${i})" d="${d}" fill="none" stroke="${layer.line}" stroke-width="${layer.width}" stroke-linejoin="round"/>`,
          ]
        : [],
    ),
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs>${clips}</defs>${drawn}</svg>`;
}

/** One tile, or null — a missing tile leaves a grey square rather than
 *  losing the whole image. */
async function fetchTile(x: number, y: number, zoom = ZOOM, template = TILE_URL): Promise<Buffer | null> {
  const url = template.replace("{z}", String(zoom)).replace("{x}", String(x)).replace("{y}", String(y));
  // One retry: a tile server under load drops the odd request.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await download(url);
    } catch (err) {
      console.warn(`Zone map tile failed (try ${attempt} of 2):`, err instanceof Error ? err.message : err);
    }
  }
  return null;
}

const escapeMarkup = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One line of caption text as a transparent image. */
function renderLine(text: string, size: number, color: string) {
  return sharp({
    text: {
      text: `<span foreground="${color}">${escapeMarkup(text)}</span>`,
      font: `Geist ${size}`,
      fontfile: FONT_FILE,
      dpi: 72,
      rgba: true,
      wrap: "none",
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
}

/** One line of caption text, never wider than `width`: a long line (a point
 *  inside many restricted areas, say) is cut short with an ellipsis, since
 *  sharp refuses to paste anything bigger than the image. */
async function textImage(text: string, size: number, color: string, width: number): Promise<Buffer> {
  let line = text;
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data, info } = await renderLine(line, size, color);
    if (info.width <= width) return data;
    // Cut in proportion to the overflow, a little extra for the ellipsis.
    const keep = Math.floor(line.length * (width / info.width)) - 2;
    line = `${text.slice(0, Math.max(1, keep)).trimEnd()}…`;
  }
  // Still too wide after several cuts: crop it rather than lose the image.
  const { data, info } = await renderLine(line, size, color);
  return sharp(data).extract({ left: 0, top: 0, width: Math.min(info.width, width), height: info.height }).png().toBuffer();
}

const PIN = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="48" viewBox="0 0 36 48">
  <path d="M18 47C18 47 34 28.5 34 18A16 16 0 0 0 2 18C2 28.5 18 47 18 47Z" fill="#111827" stroke="#fff" stroke-width="2.5"/>
  <circle cx="18" cy="18" r="6" fill="#fff"/>
</svg>`;

const timeFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export async function renderZoneMap({
  lat,
  lon,
  zone,
  details,
  checkedAt,
  label,
  radius = 0,
  samples = [],
  base = "street",
  event,
}: ZoneMapInput): Promise<Buffer> {
  const hasEvent = !!(event && (event.client || event.when || event.weather));
  const forecast = event?.forecast;
  const eventHeight = hasEvent ? WHO_BAND + (forecast ? weatherHeight(forecast) : 0) : 0;
  const totalHeight = HEIGHT + eventHeight;
  const mapHeight = HEIGHT - CAPTION;
  const zoom = zoomFor(radius);
  const satellite = base === "satellite";
  const [px, py] = worldPixel(lat, lon, zoom);
  const left = Math.round(px - WIDTH / 2);
  const top = Math.round(py - mapHeight / 2);

  const firstX = Math.floor(left / TILE);
  const firstY = Math.floor(top / TILE);
  const lastX = Math.floor((left + WIDTH - 1) / TILE);
  const lastY = Math.floor((top + mapHeight - 1) / TILE);

  const tiles: Array<{ x: number; y: number }> = [];
  for (let x = firstX; x <= lastX; x++) for (let y = firstY; y <= lastY; y++) tiles.push({ x, y });
  const [images, overlay] = await Promise.all([
    Promise.all(tiles.map(({ x, y }) => fetchTile(x, y, zoom, satellite ? SATELLITE_URL : TILE_URL))),
    zoneOverlay(left, top, WIDTH, mapHeight, zoom, !satellite),
  ]);
  if (images.every((image) => !image)) throw new Error("No map tiles could be loaded.");

  const map = await sharp({
    create: { width: WIDTH, height: mapHeight, channels: 4, background: "#e5e7eb" },
  })
    .composite(
      tiles.flatMap(({ x, y }, i) => {
        const input = images[i];
        return input ? [{ input, left: x * TILE - left, top: y * TILE - top }] : [];
      }),
    )
    .png()
    .toBuffer();

  // The checked area: its edge, and a dot for every spot checked.
  const metresPerPixel = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const dot = (z?: Zone) => (z ? ZONE_STYLE[z].fill : "#737373");
  const areaSvg =
    radius > 0
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${mapHeight}">
    <circle cx="${px - left}" cy="${py - top}" r="${(radius / metresPerPixel).toFixed(1)}" fill="${ZONE_STYLE[zone].fill}" fill-opacity="0.08" stroke="${ZONE_STYLE[zone].fill}" stroke-width="3" stroke-dasharray="10 6"/>
    ${samples
      .map((s) => {
        const [sx, sy] = worldPixel(s.lat, s.lon, zoom);
        return `<circle cx="${(sx - left).toFixed(1)}" cy="${(sy - top).toFixed(1)}" r="6" fill="${dot(s.zone)}" stroke="#fff" stroke-width="2"/>`;
      })
      .join("")}
  </svg>`
      : "";

  const style = ZONE_STYLE[zone];
  const pillWidth = 230;
  const captionSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${CAPTION}">
    <rect width="${WIDTH}" height="${CAPTION}" fill="#ffffff"/>
    <rect width="${WIDTH}" height="1" fill="#d4d4d4"/>
    <rect x="20" y="14" width="${pillWidth}" height="42" rx="8" fill="${style.fill}"/>
  </svg>`;

  const restricted =
    details.length === 0
      ? "Not inside any restricted area on the DigitalSky map."
      : details.slice(0, 2).join("  ·  ") + (details.length > 2 ? `  ·  and ${details.length - 2} more` : "");

  const textWidth = WIDTH - 40;
  const [pill, heading, where, areas, credit] = await Promise.all([
    textImage(style.label, 26, "#ffffff", pillWidth - 12),
    textImage(label || "DigitalSky airspace check (digitalsky.aai.aero)", 17, "#111827", textWidth - pillWidth - 16),
    textImage(
      `${lat.toFixed(6)}, ${lon.toFixed(6)}${radius > 0 ? `  ·  area ${radius >= 1000 ? `${radius / 1000} km` : `${radius} m`} around, ${samples.length} spots` : ""}  ·  checked ${timeFormat.format(checkedAt)} IST`,
      14,
      "#525252",
      textWidth,
    ),
    textImage(restricted, 13, "#404040", textWidth),
    textImage(`${satellite ? SATELLITE_ATTRIBUTION : TILE_ATTRIBUTION}  ·  Zones: DigitalSky airspace map (AAI)`, 11, "#a3a3a3", textWidth),
  ]);
  const pillMeta = await sharp(pill).metadata();

  // The event band: client and date, then the weather drawn like the Zone Map's weather card.
  const eventLayers: Array<{ input: Buffer; left: number; top: number }> = [];
  if (hasEvent && event) {
    const top = HEIGHT;
    const shapes: string[] = [`<rect width="${WIDTH}" height="${eventHeight}" fill="#f5f5f5"/><rect width="${WIDTH}" height="1" fill="#d4d4d4"/>`];
    /** Text at (x, y); "center" centres it on x within `width`. */
    const put = async (t: string, size: number, color: string, x: number, y: number, width: number, align: "left" | "center" | "right" = "left") => {
      const img = await textImage(t, size, color, width);
      const w = (await sharp(img).metadata()).width ?? 0;
      const left = align === "center" ? x + (width - w) / 2 : align === "right" ? x + width - w : x;
      eventLayers.push({ input: img, left: Math.round(left), top: Math.round(top + y) });
    };
    const who = [event.client ? `Client: ${event.client}` : "", event.when ? `Event: ${event.when}` : ""].filter(Boolean).join("   ·   ");
    if (who) await put(who, 17, "#111827", 20, 12, textWidth);

    if (forecast) {
      const W = WIDTH - 40;
      let y = WHO_BAND + 4;
      // Card
      shapes.push(`<rect x="12" y="${WHO_BAND - 2}" width="${WIDTH - 24}" height="${weatherHeight(forecast) - 6}" rx="12" fill="#ffffff" stroke="#e5e5e5"/>`);
      await put("WEATHER", 12, "#737373", 20, y + 4, 200);
      await put("Open-Meteo", 11, "#a3a3a3", 20, y + 4, W, "right");
      y += 22;
      // Verdict banner
      const v = VERDICT_STYLE[forecast.verdict.level];
      shapes.push(`<rect x="20" y="${y}" width="${W}" height="56" rx="8" fill="${v.bg}"/>`);
      await put((event.weather?.label ?? "").toUpperCase(), 24, v.fg, 32, y + 6, W - 24);
      await put(forecast.verdict.reasons.join(" · "), 12, v.fg, 32, y + 36, W - 24);
      y += 64;
      // Note
      const note = weatherNote(forecast);
      if (note) {
        shapes.push(`<rect x="20" y="${y}" width="${W}" height="38" rx="8" fill="#fffbeb"/>`);
        await put(note, 13, "#92400e", 32, y + 11, W - 24);
        y += 46;
      }
      y += 4;
      // Six tiles
      const tiles = weatherTiles(forecast);
      const gap = 8;
      const tw = (W - gap * (tiles.length - 1)) / tiles.length;
      for (const [n, [k, val]] of tiles.entries()) {
        const x = 20 + n * (tw + gap);
        shapes.push(`<rect x="${x.toFixed(1)}" y="${y}" width="${tw.toFixed(1)}" height="56" rx="8" fill="#fafafa"/>`);
        await put(k, 12, "#737373", x, y + 8, tw, "center");
        await put(val, 19, "#171717", x, y + 26, tw, "center");
      }
      y += 64;
      await put(weatherSummary(forecast), 13, "#737373", 20, y + 4, W);
      y += 28;
      // Hours, across: Time / Wind / Gust / Rain
      const hours = forecast.hours.slice(0, 11);
      const labelW = 110;
      const cw = (W - labelW) / Math.max(hours.length, 1);
      shapes.push(`<rect x="20" y="${y}" width="${W}" height="${4 * 24}" rx="8" fill="#ffffff" stroke="#f0f0f0"/>`);
      shapes.push(`<rect x="20" y="${y}" width="${W}" height="24" rx="8" fill="#fafafa"/>`);
      const sel = hours.findIndex((h) => h.time === forecast.time);
      if (sel >= 0) shapes.push(`<rect x="${(20 + labelW + sel * cw).toFixed(1)}" y="${y}" width="${cw.toFixed(1)}" height="${4 * 24}" fill="#e5e5e5" opacity="0.7"/>`);
      const rowNames = ["Time", "Wind km/h", "Gust km/h", "Rain"];
      for (let r = 0; r < 4; r++) {
        if (r > 0) shapes.push(`<rect x="20" y="${y + r * 24}" width="${W}" height="1" fill="#f0f0f0"/>`);
        await put(rowNames[r], 12, "#737373", 30, y + r * 24 + 6, labelW - 10);
        for (const [n, h] of hours.entries()) {
          const cell = hourCells(h)[r];
          await put(cell, 13, n === sel ? "#111827" : r === 0 ? "#525252" : "#262626", 20 + labelW + n * cw, y + r * 24 + 5, cw, "center");
        }
      }
    }
    eventLayers.unshift({
      input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${eventHeight}">${shapes.join("")}</svg>`),
      left: 0,
      top,
    });
  }

  return sharp({
    create: { width: WIDTH, height: totalHeight, channels: 4, background: "#ffffff" },
  })
    .composite([
      { input: map, left: 0, top: 0 },
      { input: Buffer.from(overlay), left: 0, top: 0 },
      ...(areaSvg ? [{ input: Buffer.from(areaSvg), left: 0, top: 0 }] : []),
      // The pin's tip is the point.
      { input: Buffer.from(PIN), left: Math.round(WIDTH / 2 - 18), top: Math.round(mapHeight / 2 - 48) },
      { input: Buffer.from(captionSvg), left: 0, top: mapHeight },
      { input: pill, left: 20 + Math.round((pillWidth - (pillMeta.width ?? 0)) / 2), top: mapHeight + 14 + Math.round((42 - (pillMeta.height ?? 0)) / 2) },
      { input: heading, left: 20 + pillWidth + 16, top: mapHeight + 25 },
      { input: where, left: 20, top: mapHeight + 64 },
      { input: areas, left: 20, top: mapHeight + 86 },
      { input: credit, left: 20, top: mapHeight + 108 },
      ...eventLayers,
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
}
