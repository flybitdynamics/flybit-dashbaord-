import "server-only";

/* Weather for a place at a date and time, for planning a drone show, from
 * Open-Meteo (free, no key). Up to 16 days ahead it is the forecast; further
 * out there is no forecast yet, so the same date last year is shown as a
 * rough guide. Only the coordinates and date are sent. */

const FORECAST = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE = "https://archive-api.open-meteo.com/v1/archive";

export type WeatherHour = {
  time: string;
  temp: number | null;
  rainChance: number | null;
  rain: number | null;
  cloud: number | null;
  visibility: number | null;
  wind: number | null;
  gust: number | null;
  windHigh: number | null;
  direction: number | null;
};

export type FlyVerdict = { level: "good" | "caution" | "no"; reasons: string[] };

/** Rough limits for a drone light show; the show team has the final word. */
export function verdict(h: WeatherHour): FlyVerdict {
  const no: string[] = [];
  const caution: string[] = [];
  const wind = Math.max(h.wind ?? 0, h.windHigh ?? 0);
  if (wind > 30) no.push(`strong wind (${Math.round(wind)} km/h)`);
  else if (wind > 20) caution.push(`breezy (${Math.round(wind)} km/h)`);
  if ((h.gust ?? 0) > 40) no.push(`gusts ${Math.round(h.gust ?? 0)} km/h`);
  else if ((h.gust ?? 0) > 28) caution.push(`gusts ${Math.round(h.gust ?? 0)} km/h`);
  if ((h.rain ?? 0) >= 0.5) no.push(`rain (${h.rain} mm)`);
  if ((h.rainChance ?? 0) >= 60) no.push(`${h.rainChance}% chance of rain`);
  else if ((h.rainChance ?? 0) >= 30) caution.push(`${h.rainChance}% chance of rain`);
  if (h.visibility != null && h.visibility < 2000) no.push(`low visibility (${(h.visibility / 1000).toFixed(1)} km)`);
  else if (h.visibility != null && h.visibility < 5000) caution.push(`haze (${(h.visibility / 1000).toFixed(1)} km visibility)`);
  if (no.length) return { level: "no", reasons: [...no, ...caution] };
  if (caution.length) return { level: "caution", reasons: caution };
  return { level: "good", reasons: ["light wind, no rain expected"] };
}

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export interface WeatherResult {
  source: "forecast" | "last-year" | "past";
  date: string;
  shownDate: string;
  time: string;
  at: WeatherHour;
  verdict: FlyVerdict;
  hours: WeatherHour[];
}

export const VERDICT_LABEL: Record<FlyVerdict["level"], string> = {
  good: "Good to fly",
  caution: "Fly with care",
  no: "Not good to fly",
};

/** One line for captions and reports, e.g. "25 °C · wind 3 km/h · gusts 8 km/h · rain 0%". */
export function weatherLine(w: WeatherResult): string {
  const a = w.at;
  const r = (v: number | null) => (v == null ? "—" : String(Math.round(v)));
  return [
    `${r(a.temp)} °C`,
    `wind ${r(a.wind)} km/h`,
    `gusts ${r(a.gust)} km/h`,
    a.windHigh != null ? `at 120 m ${r(a.windHigh)} km/h` : "",
    a.rainChance != null ? `rain ${a.rainChance}%` : a.rain != null ? `rain ${a.rain} mm` : "",
    a.visibility != null ? `visibility ${(a.visibility / 1000).toFixed(1)} km` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function getWeather(lat: number, lon: number, date: string, time: string): Promise<WeatherResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error("Pick a place, a date and a time.");
  }
  const now = today();
  const forecastEnd = addDays(now, 15);
  const pastLimit = addDays(now, -90);
  let source: "forecast" | "last-year" | "past";
  let base: string;
  let day = date;
  let hourly =
    "temperature_2m,precipitation_probability,precipitation,cloud_cover,visibility,wind_speed_10m,wind_gusts_10m,wind_direction_10m,wind_speed_120m";
  if (date >= pastLimit && date <= forecastEnd) {
    source = date < now ? "past" : "forecast";
    base = FORECAST;
  } else {
    // No forecast this far ahead (or this far back): the archive has what happened.
    source = date > forecastEnd ? "last-year" : "past";
    base = ARCHIVE;
    if (date > forecastEnd) {
      // The most recent past year's same date.
      day = `${now.slice(0, 4)}${date.slice(4)}`;
      if (day >= now) day = `${Number(now.slice(0, 4)) - 1}${date.slice(4)}`;
    }
    hourly = "temperature_2m,precipitation,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,wind_speed_100m";
  }

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly,
    timezone: "Asia/Kolkata",
    wind_speed_unit: "kmh",
    start_date: day,
    end_date: day,
  });
  const res = await fetch(`${base}?${params}`, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  const j = (await res.json()) as { error?: boolean; reason?: string; hourly?: Record<string, Array<number | string | null>> };
  if (!res.ok || j.error || !j.hourly) throw new Error(j.reason ?? `Weather service answered ${res.status}.`);
  const H = j.hourly;
  const num = (key: string, i: number) => {
    const v = H[key]?.[i];
    return typeof v === "number" ? v : null;
  };
  const hours: WeatherHour[] = (H.time as string[]).map((t, i) => ({
    time: t.slice(11, 16),
    temp: num("temperature_2m", i),
    rainChance: num("precipitation_probability", i),
    rain: num("precipitation", i),
    cloud: num("cloud_cover", i),
    visibility: num("visibility", i),
    wind: num("wind_speed_10m", i),
    gust: num("wind_gusts_10m", i),
    windHigh: num("wind_speed_120m", i) ?? num("wind_speed_100m", i),
    direction: num("wind_direction_10m", i),
  }));
  const hour = Number(time.slice(0, 2));
  const at = hours[Math.min(hour, hours.length - 1)];
  return {
    source,
    date,
    shownDate: day,
    time: `${String(hour).padStart(2, "0")}:00`,
    at,
    verdict: verdict(at),
    // The evening, when shows fly, plus the hours around the chosen one.
    hours: hours.filter((h, i) => i >= 16 || Math.abs(i - hour) <= 2),
  };
}

/* ---------- shared by the screenshot and the PDF, to match the Zone Map's weather card ---------- */

export const compass = (deg: number | null) =>
  deg == null ? "" : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];

const unit = (v: number | null, u: string, digits = 0) => (v == null ? "—" : `${v.toFixed(digits)} ${u}`);

export const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The six tiles: Temp, Wind, Gusts, Wind 120 m, Rain, Visibility. */
export function weatherTiles(w: WeatherResult): Array<[string, string]> {
  const a = w.at;
  return [
    ["Temp", unit(a.temp, "°C")],
    ["Wind", unit(a.wind, "km/h")],
    ["Gusts", unit(a.gust, "km/h")],
    ["Wind 120 m", unit(a.windHigh, "km/h")],
    ["Rain", a.rainChance != null ? `${a.rainChance}%` : unit(a.rain, "mm", 1)],
    ["Visibility", a.visibility != null ? `${(a.visibility / 1000).toFixed(1)} km` : "—"],
  ];
}

/** e.g. "Fri, 1 Jan 2027, 19:00 · wind from NW · cloud 2 %" */
export const weatherSummary = (w: WeatherResult) =>
  `${longDate(w.date)}, ${w.time} · wind from ${compass(w.at.direction) || "—"} · cloud ${unit(w.at.cloud, "%")}`;

/** The amber note when the numbers are not a forecast. */
export function weatherNote(w: WeatherResult): string {
  if (w.source === "last-year")
    return `No forecast this far ahead yet (forecasts go 16 days out). Shown: the weather on ${longDate(w.shownDate)}, last year — a rough guide only.`;
  if (w.source === "past") return "This date has passed — shown: what the weather was.";
  return "";
}

export const hourCells = (h: WeatherHour): [string, string, string, string] => [
  h.time,
  h.wind == null ? "—" : String(Math.round(h.wind)),
  h.gust == null ? "—" : String(Math.round(h.gust)),
  h.rainChance != null ? `${h.rainChance}%` : h.rain != null ? String(h.rain) : "—",
];
