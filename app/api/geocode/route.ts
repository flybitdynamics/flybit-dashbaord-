import { NextResponse } from "next/server";

/* Place search for the Zone Map.
 *  - With GOOGLE_MAPS_API_KEY set, suggestions come from Google Places
 *    (Autocomplete, then Place Details for the picked place's location) —
 *    the same places Google Maps knows, hotels and venues included. Session
 *    tokens tie the typing and the pick together, as Google bills them.
 *  - Otherwise, or if Google fails, from Photon (photon.komoot.io), an
 *    OpenStreetMap search built for type-ahead: it matches partial words.
 *  - Nominatim is the fallback, and names a clicked point.
 * Asked from the server so each service can be told who is asking; only the
 * search text (or the point, and the map's centre to rank nearby places first)
 * is sent. */

const PHOTON = "https://photon.komoot.io/api/";
const NOMINATIM = "https://nominatim.openstreetmap.org";
const HEADERS = { "User-Agent": "FlyBit-Dashboard/1.0 (drone show zone map)", "Accept-Language": "en" };
/** India, as west, south, east, north. */
const INDIA_BBOX = "68,6,98,38";

type Place = {
  /** Google's id; the location is fetched when this place is picked. */
  placeId?: string;
  name: string;
  detail: string;
  kind: string;
  lat?: number;
  lon?: number;
  /** south, north, west, east */
  bbox?: [number, number, number, number];
};

const GOOGLE_KEY = process.env.GOOGLE_MAPS_API_KEY ?? "";
const GOOGLE = "https://places.googleapis.com/v1";

const GOOGLE_KIND: Record<string, string> = {
  lodging: "Hotel",
  airport: "Airport",
  stadium: "Stadium",
  park: "Park",
  restaurant: "Restaurant",
  banquet_hall: "Banquet hall",
  wedding_venue: "Wedding venue",
  event_venue: "Venue",
  school: "School",
  university: "University",
  hospital: "Hospital",
  tourist_attraction: "Attraction",
  locality: "City",
  sublocality: "Area",
  sublocality_level_1: "Area",
  neighborhood: "Area",
  administrative_area_level_1: "State",
  administrative_area_level_3: "District",
  route: "Road",
  natural_feature: "Nature",
  shopping_mall: "Mall",
  place_of_worship: "Temple / worship",
  hindu_temple: "Temple",
};

async function googleSuggest(q: string, lat: string | null, lon: string | null, session: string): Promise<Place[]> {
  const body: Record<string, unknown> = { input: q, includedRegionCodes: ["in"], languageCode: "en" };
  if (session) body.sessionToken = session;
  if (lat && lon) body.locationBias = { circle: { center: { latitude: Number(lat), longitude: Number(lon) }, radius: 50000 } };
  const res = await fetch(`${GOOGLE}/places:autocomplete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(6000),
  });
  const j = (await res.json()) as {
    error?: { message?: string };
    suggestions?: Array<{
      placePrediction?: {
        placeId: string;
        text?: { text?: string };
        structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
        types?: string[];
      };
    }>;
  };
  if (!res.ok) throw new Error(j.error?.message ?? `Google answered ${res.status}.`);
  return (j.suggestions ?? []).flatMap((s) => {
    const p = s.placePrediction;
    if (!p) return [];
    const name = p.structuredFormat?.mainText?.text ?? p.text?.text ?? "";
    const detail = (p.structuredFormat?.secondaryText?.text ?? "").replace(/, India$/, "");
    // The table is in order of preference: a hotel with a restaurant is a hotel.
    const top = Object.keys(GOOGLE_KIND).find((t) => p.types?.includes(t));
    const kind = top ? GOOGLE_KIND[top] : "";
    return name ? [{ placeId: p.placeId, name, detail, kind }] : [];
  });
}

async function googleLocation(placeId: string, session: string): Promise<Pick<Place, "lat" | "lon" | "bbox">> {
  const qs = session ? `?sessionToken=${encodeURIComponent(session)}` : "";
  const res = await fetch(`${GOOGLE}/places/${encodeURIComponent(placeId)}${qs}`, {
    // Location and viewport only: the cheapest Place Details tier.
    headers: { "X-Goog-Api-Key": GOOGLE_KEY, "X-Goog-FieldMask": "location,viewport" },
    signal: AbortSignal.timeout(6000),
  });
  const j = (await res.json()) as {
    error?: { message?: string };
    location?: { latitude: number; longitude: number };
    viewport?: { low: { latitude: number; longitude: number }; high: { latitude: number; longitude: number } };
  };
  if (!res.ok || !j.location) throw new Error(j.error?.message ?? "Google did not return this place's location.");
  const v = j.viewport;
  return {
    lat: j.location.latitude,
    lon: j.location.longitude,
    bbox: v ? [v.low.latitude, v.high.latitude, v.low.longitude, v.high.longitude] : undefined,
  };
}

const KIND: Record<string, string> = {
  aerodrome: "Airport",
  city: "City",
  town: "Town",
  village: "Village",
  suburb: "Area",
  neighbourhood: "Area",
  locality: "Area",
  hamlet: "Village",
  stadium: "Stadium",
  recreation_ground: "Ground",
  park: "Park",
  lake: "Lake",
  hotel: "Hotel",
  college: "College",
  university: "University",
  school: "School",
  hospital: "Hospital",
  station: "Station",
  bus_stop: "Bus stop",
  residential: "Residential",
  district: "District",
  state: "State",
  county: "District",
};

const pretty = (v = "") => KIND[v] ?? (v ? v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "");

async function photon(q: string, lat: string | null, lon: string | null): Promise<Place[]> {
  const params = new URLSearchParams({ q, limit: "10", lang: "en", bbox: INDIA_BBOX });
  if (lat && lon) {
    params.set("lat", lat);
    params.set("lon", lon);
  }
  const res = await fetch(`${PHOTON}?${params}`, { headers: HEADERS, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Photon answered ${res.status}.`);
  const j = (await res.json()) as {
    features: Array<{
      geometry: { coordinates: [number, number] };
      properties: Record<string, string | number[] | undefined>;
    }>;
  };
  const seen = new Set<string>();
  const places: Place[] = [];
  for (const f of j.features ?? []) {
    const p = f.properties;
    const str = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
    const name = str("name") || [str("housenumber"), str("street")].filter(Boolean).join(" ") || str("city");
    if (!name) continue;
    const detail = [str("street") && str("street") !== name ? str("street") : "", str("district"), str("city") || str("county"), str("state")]
      .filter((v, i, a) => v && v !== name && a.indexOf(v) === i)
      .join(", ");
    const [lon2, lat2] = f.geometry.coordinates;
    // One road or stadium often comes in several pieces: keep the first.
    const keys = [
      `${name.toLowerCase()}|${(str("city") || str("county")).toLowerCase()}`,
      `${name.toLowerCase()}|${lat2.toFixed(2)},${lon2.toFixed(2)}`,
    ];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    const ext = Array.isArray(p.extent) && p.extent.length === 4 ? (p.extent as number[]) : null; // west, north, east, south
    places.push({
      name,
      detail,
      kind: pretty(str("osm_value") === "yes" ? str("osm_key") : str("osm_value")),
      lat: lat2,
      lon: lon2,
      bbox: ext ? [ext[3], ext[1], ext[0], ext[2]] : undefined,
    });
    if (places.length >= 8) break;
  }
  return places;
}

async function nominatim(q: string): Promise<Place[]> {
  const res = await fetch(`${NOMINATIM}/search?format=jsonv2&countrycodes=in&limit=8&q=${encodeURIComponent(q)}`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Place search answered ${res.status}.`);
  const list = (await res.json()) as Array<{ name?: string; display_name: string; lat: string; lon: string; type?: string; boundingbox?: string[] }>;
  return list.map((p) => {
    const [first, ...rest] = p.display_name.split(", ");
    const bb = p.boundingbox?.map(Number);
    return {
      name: p.name || first,
      detail: (p.name && p.name !== first ? [first, ...rest] : rest).filter((v) => v !== "India").join(", "),
      kind: pretty(p.type),
      lat: Number(p.lat),
      lon: Number(p.lon),
      bbox: bb && bb.length === 4 && bb.every(Number.isFinite) ? [bb[0], bb[1], bb[2], bb[3]] : undefined,
    };
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const lat = url.searchParams.get("lat");
  const lon = url.searchParams.get("lon");
  const session = (url.searchParams.get("session") ?? "").slice(0, 64);
  const placeId = url.searchParams.get("placeId");

  try {
    if (placeId) {
      if (!GOOGLE_KEY) return NextResponse.json({ error: "Google search is not set up." }, { status: 400 });
      return NextResponse.json({ place: await googleLocation(placeId, session) });
    }
    if (!q && lat && lon) {
      const res = await fetch(`${NOMINATIM}/reverse?format=jsonv2&zoom=16&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(8000),
      });
      const j = (await res.json()) as { display_name?: string };
      return NextResponse.json({ name: j.display_name ?? "" });
    }
    if (q.length < 2) return NextResponse.json({ places: [] });
    let places: Place[] = [];
    if (GOOGLE_KEY) {
      try {
        places = await googleSuggest(q, lat, lon, session);
        return NextResponse.json({ places, source: "google" });
      } catch (err) {
        console.warn("Google place search failed, using OpenStreetMap:", err instanceof Error ? err.message : err);
      }
    }
    try {
      places = await photon(q, lat, lon);
    } catch (err) {
      console.warn("Photon search failed, using Nominatim:", err instanceof Error ? err.message : err);
    }
    if (places.length === 0) places = await nominatim(q);
    return NextResponse.json({ places });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Place search failed." }, { status: 502 });
  }
}
