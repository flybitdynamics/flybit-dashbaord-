import "server-only";

import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import sharp from "sharp";
import { download } from "./zone-map";

/* Map tiles of DigitalSky's restricted areas, for the Zone Map page. The
 * zone shapes come as vector tiles from the server DigitalSky's own map uses
 * (it sends no CORS headers, so the browser can't read them directly); each
 * is drawn here as a see-through 256 px PNG to lay over any base map. */

const ZONE_TILES = "https://digitalsky.aai.aero/maps/dataserver_5000";
/** The zone server has no shapes past zoom 13; closer in, a zoom-13 tile is enlarged. */
const MAX_SOURCE_ZOOM = 13;
/** Further out than this the shapes are too small to matter. */
export const MIN_ZOOM = 5;
const TILE = 256;

const RED = "#ef4444";
const YELLOW = "#facc15";

/** DigitalSky's layers, in its drawing order: yellow first, red over it. */
const LAYERS: Array<{ source: string; color: string }> = [
  { source: "airport_yellow_8_12", color: YELLOW },
  { source: "airport_yellow_5_8", color: YELLOW },
  { source: "airport_red", color: RED },
  { source: "ib_25", color: RED },
  { source: "red_zones", color: RED },
  { source: "tem_red_zones", color: RED },
];

const rendered = new Map<string, Buffer>();
const CACHE_LIMIT = 3000;
let blank: Promise<Buffer> | null = null;

export function blankTile(): Promise<Buffer> {
  blank ??= sharp({ create: { width: TILE, height: TILE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();
  return blank;
}

/** One layer's shapes inside the requested tile, as an SVG path. */
async function layerPath(source: string, z: number, x: number, y: number): Promise<string> {
  const depth = Math.max(0, z - MAX_SOURCE_ZOOM);
  const sz = z - depth;
  const sx = x >> depth;
  const sy = y >> depth;
  const scale = TILE * 2 ** depth; // the source tile, in output pixels
  const ox = -(x - sx * 2 ** depth) * TILE;
  const oy = -(y - sy * 2 ** depth) * TILE;

  let buffer: Buffer;
  try {
    buffer = await download(`${ZONE_TILES}/${source}/${sz}/${sx}/${sy}`);
  } catch {
    return "";
  }
  const layer = buffer.length ? new VectorTile(new PbfReader(buffer)).layers.default : undefined;
  if (!layer) return "";
  const unit = scale / layer.extent;
  let d = "";
  for (let f = 0; f < layer.length; f++) {
    const feature = layer.feature(f);
    if (feature.type !== 3) continue; // polygons only
    for (const ring of feature.loadGeometry()) {
      d += ring.map((p, k) => `${k ? "L" : "M"}${(ox + p.x * unit).toFixed(1)} ${(oy + p.y * unit).toFixed(1)}`).join("") + "Z";
    }
  }
  return d;
}

export async function renderZoneTile(z: number, x: number, y: number): Promise<Buffer> {
  if (z < MIN_ZOOM || z > 22) return blankTile();
  const key = `${z}/${x}/${y}`;
  const hit = rendered.get(key);
  if (hit) return hit;

  const paths = await Promise.all(LAYERS.map((l) => layerPath(l.source, z, x, y)));
  let png: Buffer;
  if (paths.every((d) => !d)) {
    png = await blankTile();
  } else {
    const width = z >= 12 ? 1.5 : 1;
    const body = LAYERS.map((l, i) =>
      paths[i]
        ? `<path d="${paths[i]}" fill="${l.color}" fill-opacity="0.38" fill-rule="nonzero" stroke="${l.color}" stroke-opacity="0.9" stroke-width="${width}" stroke-linejoin="round"/>`
        : "",
    ).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}">${body}</svg>`;
    png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  }
  if (rendered.size >= CACHE_LIMIT) rendered.delete(rendered.keys().next().value as string);
  rendered.set(key, png);
  return png;
}
