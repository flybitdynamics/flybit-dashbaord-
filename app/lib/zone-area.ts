import "server-only";

import { lookUpZone } from "./digitalsky";
import type { Zone } from "./types";
import { samplePoints } from "@/app/zone-map/zones";

export interface AreaCheck {
  lat: number;
  lon: number;
  radius: number;
  zone: Zone;
  details: string[];
  counts: Record<Zone, number>;
  failed: number;
  samples: Array<{ lat: number; lon: number; zone?: Zone }>;
  checkedAt: Date;
}

const RANK: Record<Zone, number> = { green: 0, yellow: 1, red: 2 };

/** Checks a point, or the spots across an area, on DigitalSky — the same
 *  sampling the Zone Map page uses — and keeps the worst zone. */
export async function checkArea(lat: number, lon: number, radius = 0): Promise<AreaCheck> {
  const points = samplePoints(lat, lon, Math.min(Math.max(radius, 0), 5000));
  const answers: Array<{ zone?: Zone; details?: string[] }> = new Array(points.length);
  let next = 0;
  const worker = async () => {
    while (next < points.length) {
      const i = next++;
      try {
        answers[i] = await lookUpZone(points[i].lat, points[i].lon);
      } catch {
        answers[i] = {};
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, points.length) }, worker));

  const counts: Record<Zone, number> = { green: 0, yellow: 0, red: 0 };
  let zone: Zone | undefined;
  let failed = 0;
  const details = new Set<string>();
  answers.forEach((a) => {
    if (!a.zone) {
      failed++;
      return;
    }
    counts[a.zone]++;
    if (!zone || RANK[a.zone] > RANK[zone]) zone = a.zone;
    a.details?.forEach((d) => details.add(d));
  });
  if (!zone) throw new Error("DigitalSky did not answer for this place.");
  return {
    lat,
    lon,
    radius,
    zone,
    details: Array.from(details),
    counts,
    failed,
    samples: points.map((p, i) => ({ ...p, zone: answers[i]?.zone })),
    checkedAt: new Date(),
  };
}
