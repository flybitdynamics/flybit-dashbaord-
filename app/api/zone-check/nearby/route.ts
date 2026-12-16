import { NextResponse } from "next/server";
import { findGreenNearby } from "@/app/lib/zone-nearby";
import { venuesAround } from "@/app/lib/places-nearby";

export const maxDuration = 90;

/** Green-zone spots near a place, with room for a show. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { lat?: number; lon?: number; rangeKm?: number; clearance?: number };
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 6 || lat > 38 || lon < 68 || lon > 98) {
    return NextResponse.json({ error: "Pick a place in India first." }, { status: 400 });
  }
  try {
    const rangeKm = Math.min(Math.max(Number(body.rangeKm) || 5, 0.5), 20);
    const venues = await venuesAround(lat, lon, rangeKm * 1000).catch(() => []);
    const result = await findGreenNearby(lat, lon, rangeKm, Number(body.clearance) || 200, venues);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Nearby green search failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "The search failed." }, { status: 502 });
  }
}
