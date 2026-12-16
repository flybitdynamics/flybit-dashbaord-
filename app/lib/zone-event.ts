import "server-only";

import { VERDICT_LABEL, getWeather, weatherLine, type WeatherResult } from "./weather";
import type { ZoneEvent } from "./zone-map";

/** What the Zone Map sends with a screenshot or PDF: the plan's client, date and time. */
export interface EventInput {
  client?: string;
  date?: string;
  time?: string;
}

const longWhen = (date?: string, time?: string) => {
  if (!date) return "";
  const d = new Date(`${date}T${time && /^\d{2}:\d{2}$/.test(time) ? time : "00:00"}:00`);
  const day = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  return time ? `${day}, ${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : day;
};

/** The event band for one place: client, when, and the weather there at that hour. */
export async function eventFor(lat: number, lon: number, input?: EventInput): Promise<{ event?: ZoneEvent; weather?: WeatherResult }> {
  if (!input || (!input.client && !input.date)) return {};
  const client = String(input.client ?? "").trim().slice(0, 80);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "") ? input.date : undefined;
  const time = /^\d{2}:\d{2}$/.test(input.time ?? "") ? input.time : undefined;
  let weather: WeatherResult | undefined;
  if (date) weather = await getWeather(lat, lon, date, time ?? "19:00").catch(() => undefined);
  return {
    weather,
    event: {
      client: client || undefined,
      when: longWhen(date, time) || undefined,
      forecast: weather,
      weather: weather
        ? {
            level: weather.verdict.level,
            label: VERDICT_LABEL[weather.verdict.level],
            line: weatherLine(weather),
            note:
              weather.source === "last-year"
                ? `no forecast yet — weather on ${weather.shownDate} last year`
                : weather.source === "past"
                  ? "recorded weather"
                  : "forecast",
          }
        : undefined,
    },
  };
}
