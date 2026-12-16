import { NextResponse } from "next/server";
import { lookUpZone } from "@/app/lib/digitalsky";
import type { Zone } from "@/app/lib/types";

export const maxDuration = 60;

const MAX_POINTS = 40;
const AT_ONCE = 6;

type Result = { lat: number; lon: number; zone?: Zone; details?: string[]; error?: string };

/** Checks several points on DigitalSky at once — the Zone Map's points, or
 *  the ring of points it samples around an area. */
export async function POST(req: Request) {
  let points: Array<{ lat: number; lon: number }> = [];
  try {
    ({ points = [] } = (await req.json()) as { points?: Array<{ lat: number; lon: number }> });
  } catch {
    // Falls through to the check below.
  }
  points = points
    .filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon))
    .map((p) => ({ lat: Number(p.lat), lon: Number(p.lon) }));
  if (points.length === 0) return NextResponse.json({ error: "No points to check." }, { status: 400 });
  if (points.length > MAX_POINTS) {
    return NextResponse.json({ error: `Check at most ${MAX_POINTS} points at a time.` }, { status: 400 });
  }

  const results: Result[] = new Array(points.length);
  let next = 0;
  async function worker() {
    while (next < points.length) {
      const i = next++;
      const { lat, lon } = points[i];
      if (lat < 6 || lat > 38 || lon < 68 || lon > 98) {
        results[i] = { lat, lon, error: "Outside India — DigitalSky covers India only." };
        continue;
      }
      try {
        results[i] = { lat, lon, ...(await lookUpZone(lat, lon)) };
      } catch (err) {
        results[i] = { lat, lon, error: err instanceof Error ? err.message : "The DigitalSky lookup failed." };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, points.length) }, worker));
  return NextResponse.json({ results });
}
