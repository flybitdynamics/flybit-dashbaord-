"use client";

import { useEffect, useState } from "react";

/* The weather at the current place for the event's date and time, from
 * Open-Meteo through /api/weather, with a plain "good to fly?" reading. */

type Hour = {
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
type Weather = {
  source: "forecast" | "last-year" | "past";
  date: string;
  shownDate: string;
  time: string;
  at: Hour;
  verdict: { level: "good" | "caution" | "no"; reasons: string[] };
  hours: Hour[];
};

const VERDICT = {
  good: { label: "Good to fly", cls: "bg-emerald-600 text-white" },
  caution: { label: "Fly with care", cls: "bg-yellow-400 text-neutral-900" },
  no: { label: "Not good to fly", cls: "bg-red-600 text-white" },
};

const compass = (deg: number | null) =>
  deg == null ? "" : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
const n = (v: number | null, unit: string, digits = 0) => (v == null ? "—" : `${v.toFixed(digits)} ${unit}`);
const longDate = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";

export function WeatherCard({
  lat,
  lon,
  date,
  time,
  onDate,
  onTime,
}: {
  lat: number | null;
  lon: number | null;
  date: string;
  time: string;
  onDate: (v: string) => void;
  onTime: (v: string) => void;
}) {
  const key = lat != null && lon != null && date && time ? `${lat.toFixed(4)},${lon.toFixed(4)},${date},${time}` : null;
  const [result, setResult] = useState<{ key: string; data?: Weather; error?: string } | null>(null);
  const loading = !!key && result?.key !== key;

  useEffect(() => {
    if (!key || lat == null || lon == null) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/weather?lat=${lat}&lon=${lon}&date=${date}&time=${time}`, { signal: ctrl.signal })
        .then(async (r) => {
          const j = (await r.json()) as Weather & { error?: string };
          setResult(r.ok ? { key, data: j } : { key, error: j.error ?? "The weather could not be loaded." });
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setResult({ key, error: "The weather could not be loaded." });
        });
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, lat, lon, date, time]);

  const w = result?.key === key ? result.data : undefined;
  const err = result?.key === key ? result.error : undefined;
  const input = "rounded-md border border-neutral-300 px-2 py-1.5 text-sm";

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Weather</span>
        <span className="text-[10px] text-neutral-400">Open-Meteo</span>
      </div>
      <div className="mt-2 flex gap-2">
        <input type="date" value={date} onChange={(e) => onDate(e.target.value)} className={`${input} min-w-0 flex-1`} aria-label="Event date" />
        <input type="time" value={time} step={3600} onChange={(e) => onTime(e.target.value)} className={`${input} w-28`} aria-label="Event time" />
      </div>

      {!key && <p className="mt-3 text-xs text-neutral-500">Check a place and pick a date to see its weather.</p>}
      {loading && <p className="mt-3 animate-pulse text-xs text-neutral-500">Loading weather…</p>}
      {err && !loading && <p className="mt-3 text-xs text-red-600">{err}</p>}

      {w && !loading && (
        <>
          <div className={`mt-3 rounded-lg px-3 py-2 ${VERDICT[w.verdict.level].cls}`}>
            <div className="text-lg font-extrabold uppercase leading-tight">{VERDICT[w.verdict.level].label}</div>
            <div className="text-[11px] font-medium opacity-90">{w.verdict.reasons.join(" · ")}</div>
          </div>
          {w.source === "last-year" && (
            <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
              No forecast this far ahead yet (forecasts go 16 days out). Shown: the weather on {longDate(w.shownDate)}, last year — a rough guide only.
            </p>
          )}
          {w.source === "past" && <p className="mt-2 text-[11px] text-neutral-500">This date has passed — shown: what the weather was.</p>}
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
            {[
              ["Temp", n(w.at.temp, "°C")],
              ["Wind", n(w.at.wind, "km/h")],
              ["Gusts", n(w.at.gust, "km/h")],
              ["Wind 120 m", n(w.at.windHigh, "km/h")],
              ["Rain", w.at.rainChance != null ? `${w.at.rainChance}%` : n(w.at.rain, "mm", 1)],
              ["Visibility", w.at.visibility != null ? `${(w.at.visibility / 1000).toFixed(1)} km` : "—"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-md bg-neutral-50 px-1 py-1.5">
                <div className="text-[10px] text-neutral-500">{k}</div>
                <div className="text-sm font-semibold text-neutral-900">{v}</div>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-neutral-500">
            {longDate(w.date)}, {w.time} · wind from {compass(w.at.direction)} · cloud {n(w.at.cloud, "%")}
          </p>
          <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-neutral-100">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-neutral-50 text-neutral-500">
                <tr>
                  <th className="px-2 py-1 text-left font-medium">Time</th>
                  <th className="px-2 py-1 text-right font-medium">Wind</th>
                  <th className="px-2 py-1 text-right font-medium">Gust</th>
                  <th className="px-2 py-1 text-right font-medium">Rain</th>
                </tr>
              </thead>
              <tbody>
                {w.hours.map((h) => (
                  <tr
                    key={h.time}
                    onClick={() => onTime(h.time)}
                    className={`cursor-pointer border-t border-neutral-100 hover:bg-neutral-50 ${h.time === w.time ? "bg-neutral-100 font-semibold" : ""}`}
                  >
                    <td className="px-2 py-1">{h.time}</td>
                    <td className="px-2 py-1 text-right">{h.wind == null ? "—" : Math.round(h.wind)}</td>
                    <td className="px-2 py-1 text-right">{h.gust == null ? "—" : Math.round(h.gust)}</td>
                    <td className="px-2 py-1 text-right">{h.rainChance != null ? `${h.rainChance}%` : h.rain != null ? `${h.rain}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
