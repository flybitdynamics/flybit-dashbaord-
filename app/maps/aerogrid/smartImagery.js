import L from 'leaflet';

/*
 * Esri's satellite imagery is sharper in some places than others. Where it has
 * no picture at a zoom level it still answers, with a grey "Map data not yet
 * available" tile. This layer asks Esri's tile map which levels exist first,
 * and where a level is missing it enlarges the closest sharper level it has,
 * so zooming in keeps showing the ground instead of the grey notice.
 */

const BASE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
const BLOCK = 16; // tiles per side asked about in one tile-map request
const MIN_FALLBACK_ZOOM = 10;

const blocks = new Map(); // `${z}/${bx}/${by}` -> Promise<Uint8Array | null>

function block(z, bx, by) {
  const key = `${z}/${bx}/${by}`;
  if (!blocks.has(key)) {
    const top = by * BLOCK;
    const left = bx * BLOCK;
    const p = fetch(`${BASE}/tilemap/${z}/${top}/${left}/${BLOCK}/${BLOCK}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j || !j.valid || !Array.isArray(j.data)) return null;
        const loc = j.location || { top, left, width: BLOCK, height: BLOCK };
        return { loc, data: j.data };
      })
      .catch(() => null);
    blocks.set(key, p);
  }
  return blocks.get(key);
}

/** true / false, or null when Esri can't say (then the tile is just tried). */
async function available(z, x, y) {
  const b = await block(z, Math.floor(x / BLOCK), Math.floor(y / BLOCK));
  if (!b) return null;
  const { loc, data } = b;
  const col = x - loc.left;
  const row = y - loc.top;
  if (col < 0 || row < 0 || col >= loc.width || row >= loc.height) return null;
  return data[row * loc.width + col] === 1;
}

/** How many levels up from z the nearest real imagery is. */
async function levelsUp(z, x, y) {
  for (let d = 0; z - d >= MIN_FALLBACK_ZOOM; d++) {
    const ok = await available(z - d, x >> d, y >> d);
    if (ok !== false) return d;
  }
  return Math.max(0, z - MIN_FALLBACK_ZOOM);
}

const SmartImagery = L.TileLayer.extend({
  createTile(coords, done) {
    const size = this.getTileSize();
    const tile = document.createElement('div');
    tile.style.overflow = 'hidden';
    tile.style.width = `${size.x}px`;
    tile.style.height = `${size.y}px`;

    const img = document.createElement('img');
    img.alt = '';
    img.setAttribute('role', 'presentation');
    if (this.options.crossOrigin || this.options.crossOrigin === '') {
      img.crossOrigin = this.options.crossOrigin === true ? '' : this.options.crossOrigin;
    }
    img.style.position = 'absolute';
    img.style.maxWidth = 'none';
    img.onload = () => done(null, tile);
    img.onerror = (e) => done(e, tile);

    const z = this._getZoomForUrl();
    levelsUp(z, coords.x, coords.y).then((d) => {
      const scale = 2 ** d;
      const px = coords.x >> d;
      const py = coords.y >> d;
      img.style.width = `${size.x * scale}px`;
      img.style.height = `${size.y * scale}px`;
      img.style.left = `${-(coords.x - px * scale) * size.x}px`;
      img.style.top = `${-(coords.y - py * scale) * size.y}px`;
      img.src = `${BASE}/tile/${z - d}/${py}/${px}`;
      tile.appendChild(img);
    });
    return tile;
  },
});

export function smartImageryLayer(options = {}) {
  return new SmartImagery(`${BASE}/tile/{z}/{y}/{x}`, {
    attribution: '&copy; Esri &mdash; Maxar, Earthstar Geographics',
    maxNativeZoom: 22,
    maxZoom: 22,
    crossOrigin: true,
    ...options,
  });
}
