import "server-only";

/* What is around a spot, for the Zone Map's green-zone finder:
 *  - venues a show could use (party plots, lawns, grounds, farms, event
 *    venues) from Google Places, when GOOGLE_MAPS_API_KEY is set;
 *  - what the ground itself is (park, farmland, school…) from OpenStreetMap
 *    via Photon, free.
 * Only coordinates and the search words are sent. */

const GOOGLE_KEY = process.env.GOOGLE_MAPS_API_KEY ?? "";
const GOOGLE = "https://places.googleapis.com/v1";
const PHOTON = "https://photon.komoot.io/reverse";

/** Kinds of place where drones could fly over open ground. */
const VENUE_TYPES = [
  "event_venue",
  "wedding_venue",
  "banquet_hall",
  "park",
  "stadium",
  "athletic_field",
  "sports_complex",
  "farm",
  "golf_course",
  "campground",
  "convention_center",
  "community_center",
];

export interface Venue {
  id: string;
  name: string;
  kind: string;
  address: string;
  lat: number;
  lon: number;
}

type GPlace = {
  id: string;
  displayName?: { text?: string };
  primaryTypeDisplayName?: { text?: string };
  shortFormattedAddress?: string;
  location?: { latitude: number; longitude: number };
};

const FIELDS = "places.id,places.displayName,places.primaryTypeDisplayName,places.shortFormattedAddress,places.location";

function toVenue(p: GPlace): Venue | null {
  if (!p.location || !p.displayName?.text) return null;
  return {
    id: p.id,
    name: p.displayName.text,
    kind: p.primaryTypeDisplayName?.text ?? "",
    address: p.shortFormattedAddress ?? "",
    lat: p.location.latitude,
    lon: p.location.longitude,
  };
}

async function google(path: string, body: unknown): Promise<Venue[]> {
  const res = await fetch(`${GOOGLE}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_KEY, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await res.json()) as { places?: GPlace[]; error?: { message?: string } };
  if (!res.ok) throw new Error(j.error?.message ?? `Google answered ${res.status}.`);
  return (j.places ?? []).map(toVenue).filter((v): v is Venue => !!v);
}

const circle = (lat: number, lon: number, radius: number) => ({
  circle: { center: { latitude: lat, longitude: lon }, radius: Math.min(Math.max(radius, 50), 50000) },
});

/** Party plots, lawns, grounds and venues within `radiusM`, nearest first. */
export async function venuesAround(lat: number, lon: number, radiusM: number): Promise<Venue[]> {
  if (!GOOGLE_KEY) return [];
  const [typed, plots, grounds] = await Promise.all([
    google("places:searchNearby", {
      includedPrimaryTypes: VENUE_TYPES,
      maxResultCount: 20,
      rankPreference: "DISTANCE",
      locationRestriction: circle(lat, lon, radiusM),
    }).catch(() => []),
    google("places:searchText", { textQuery: "party plot", maxResultCount: 20, locationBias: circle(lat, lon, radiusM) }).catch(() => []),
    google("places:searchText", { textQuery: "open ground lawn farm", maxResultCount: 20, locationBias: circle(lat, lon, radiusM) }).catch(() => []),
  ]);
  const seen = new Set<string>();
  return [...plots, ...typed, ...grounds].filter((v) => !seen.has(v.id) && !!seen.add(v.id));
}

const LAND: Record<string, string> = {
  farmland: "Farmland",
  farmyard: "Farm",
  meadow: "Open grass / meadow",
  grass: "Open grass",
  grassland: "Grassland",
  scrub: "Scrubland",
  park: "Park",
  garden: "Garden",
  recreation_ground: "Recreation ground",
  pitch: "Sports ground",
  stadium: "Stadium",
  sports_centre: "Sports centre",
  golf_course: "Golf course",
  school: "School",
  college: "College",
  university: "University",
  residential: "Residential area",
  industrial: "Industrial area",
  commercial: "Commercial area",
  retail: "Shops",
  construction: "Construction site",
  brownfield: "Vacant land",
  greenfield: "Vacant land (greenfield)",
  water: "Water",
  lake: "Lake",
  river: "River",
  wetland: "Wetland",
  forest: "Forest",
  wood: "Woods",
  village: "Village",
  hamlet: "Village",
};

/** What the ground at a spot is, roughly, and the named place on it if any. */
export async function landAt(lat: number, lon: number): Promise<{ land: string; place: string }> {
  try {
    const res = await fetch(`${PHOTON}?lat=${lat}&lon=${lon}&lang=en&limit=3&radius=0.25`, {
      headers: { "User-Agent": "FlyBit-Dashboard/1.0 (drone show zone map)" },
      signal: AbortSignal.timeout(6000),
    });
    const j = (await res.json()) as { features?: Array<{ properties: Record<string, string> }> };
    let road = "";
    for (const f of j.features ?? []) {
      const p = f.properties;
      // A road only says what the spot is next to.
      if (p.osm_key === "highway") {
        road ||= p.name ?? "";
        continue;
      }
      const land = LAND[p.osm_value] ?? "";
      if (land || p.name) return { land: land || (p.osm_value ?? "").replace(/_/g, " "), place: p.name ?? "" };
    }
    if (road) return { land: "Open ground", place: `near ${road}` };
  } catch {
    /* not essential */
  }
  return { land: "", place: "" };
}
