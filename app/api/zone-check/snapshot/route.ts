import { NextResponse } from "next/server";
import { checkArea } from "@/app/lib/zone-area";
import { renderZoneMap } from "@/app/lib/zone-map";
import { eventFor, type EventInput } from "@/app/lib/zone-event";

export const maxDuration = 60;

/** A map image of one check, zones drawn on it, to download. The zone is
 *  checked again here, so the caption only ever says what DigitalSky said. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { lat?: number; lon?: number; radius?: number; label?: string; base?: string; event?: EventInput };
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 6 || lat > 38 || lon < 68 || lon > 98) {
    return NextResponse.json({ error: "Coordinates must be in India." }, { status: 400 });
  }
  try {
    const [check, { event }] = await Promise.all([checkArea(lat, lon, Number(body.radius) || 0), eventFor(lat, lon, body.event)]);
    const png = await renderZoneMap({
      event,
      ...check,
      label: String(body.label ?? "").slice(0, 120),
      base: body.base === "satellite" ? "satellite" : "street",
    });
    return new Response(new Uint8Array(png), {
      headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("Zone snapshot failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "The map image could not be made." }, { status: 502 });
  }
}
