import { NextResponse } from "next/server";
import { checkArea } from "@/app/lib/zone-area";
import { renderZoneMap } from "@/app/lib/zone-map";
import { buildZoneReport, type ReportEntry } from "@/app/lib/zone-report";
import { eventFor, type EventInput } from "@/app/lib/zone-event";

export const maxDuration = 120;

const MAX = 15;

type Wanted = { lat: number; lon: number; radius?: number; label?: string };

/** The printable PDF for one or more places: each is checked again on
 *  DigitalSky and drawn on a map with the zones. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { checks?: Wanted[]; base?: string; event?: EventInput };
  const wanted = (body.checks ?? []).filter(
    (c) => Number.isFinite(c?.lat) && Number.isFinite(c?.lon) && c.lat >= 6 && c.lat <= 38 && c.lon >= 68 && c.lon <= 98,
  );
  if (wanted.length === 0) return NextResponse.json({ error: "No places in India to put in the report." }, { status: 400 });
  if (wanted.length > MAX) return NextResponse.json({ error: `Put at most ${MAX} places in one report.` }, { status: 400 });
  const base = body.base === "satellite" ? "satellite" : "street";

  const entries: Array<ReportEntry | null> = new Array(wanted.length).fill(null);
  const failures: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < wanted.length) {
      const i = next++;
      const w = wanted[i];
      const label = String(w.label ?? "").slice(0, 120);
      try {
        const [check, ev] = await Promise.all([
          checkArea(Number(w.lat), Number(w.lon), Number(w.radius) || 0),
          eventFor(Number(w.lat), Number(w.lon), body.event),
        ]);
        const image = await renderZoneMap({ ...check, label, base });
        entries[i] = { ...check, label, image, ...ev };
      } catch (err) {
        failures.push(`${label || `${w.lat}, ${w.lon}`}: ${err instanceof Error ? err.message : "failed"}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, wanted.length) }, worker));

  const done = entries.filter((e): e is ReportEntry => !!e);
  if (done.length === 0) return NextResponse.json({ error: `The report could not be made. ${failures.join(" · ")}` }, { status: 502 });
  try {
    const pdf = await buildZoneReport(done);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
        "X-Skipped": String(failures.length),
      },
    });
  } catch (err) {
    console.error("Zone report failed:", err);
    return NextResponse.json({ error: "The PDF could not be made." }, { status: 500 });
  }
}
