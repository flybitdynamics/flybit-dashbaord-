import { NextResponse } from "next/server";
import { getWeather } from "@/app/lib/weather";

/** Weather for a place at a date and time (see app/lib/weather.ts). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  const date = url.searchParams.get("date") ?? new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const time = url.searchParams.get("time") ?? "19:00";
  try {
    return NextResponse.json(await getWeather(lat, lon, date, time));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "The weather could not be loaded." }, { status: 502 });
  }
}
