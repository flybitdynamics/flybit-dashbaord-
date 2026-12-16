import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Zone } from "./types";
import type { AreaCheck } from "./zone-area";
import type { ZoneEvent } from "./zone-map";
import { hourCells, weatherNote, weatherSummary, weatherTiles, type WeatherResult } from "./weather";

/* The Zone Map's printable report: a cover page listing every place and its
 * zone, then one page per place with the map image (zones drawn on it), the
 * coordinates in both forms, what was checked and every restricted area
 * DigitalSky named. */

export interface ReportEntry extends AreaCheck {
  label: string;
  image: Buffer;
  event?: ZoneEvent;
  weather?: WeatherResult;
}

const A4: [number, number] = [595.28, 841.89];
const M = 40;
const INK = rgb(0.07, 0.09, 0.15);
const MUTED = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.85, 0.85, 0.85);
const ZONE: Record<Zone, { label: string; color: ReturnType<typeof rgb>; meaning: string }> = {
  red: { label: "RED ZONE", color: rgb(0.86, 0.15, 0.15), meaning: "Flying needs central government permission; not allowed without it." },
  yellow: { label: "YELLOW ZONE", color: rgb(0.79, 0.54, 0.02), meaning: "Flying needs permission from the air traffic control authority." },
  green: { label: "GREEN ZONE", color: rgb(0.09, 0.64, 0.29), meaning: "No restricted area on DigitalSky at the checked spots (up to 400 ft / 120 m)." },
};

const VERDICT_PDF = {
  good: { bg: rgb(0.02, 0.59, 0.41), fg: rgb(1, 1, 1) },
  caution: { bg: rgb(0.98, 0.8, 0.08), fg: rgb(0.09, 0.09, 0.09) },
  no: { bg: rgb(0.86, 0.15, 0.15), fg: rgb(1, 1, 1) },
};
const TILE = rgb(0.98, 0.98, 0.98);
const SOFT = rgb(0.94, 0.94, 0.94);

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** The standard PDF fonts only cover Latin-1-ish text. */
const clean = (t: string) =>
  t
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E -ÿ•]/g, "?");

function dms(value: number, pos: string, neg: string): string {
  const v = Math.abs(value);
  const d = Math.floor(v);
  const m = Math.floor((v - d) * 60);
  const s = ((v - d) * 60 - m) * 60;
  return `${d}° ${m}' ${s.toFixed(2)}" ${value >= 0 ? pos : neg}`;
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const tryLine = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(tryLine, size) <= width) line = tryLine;
      else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

const area = (r: number) => (r === 0 ? "The point only" : `Area ${r >= 1000 ? `${r / 1000} km` : `${r} m`} around the point`);

export async function buildZoneReport(entries: ReportEntry[], company = "FlyBit Dynamics"): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Zone check report");
  pdf.setProducer("FlyBit desk");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const made = new Date();

  const text = (page: PDFPage, t: string, x: number, y: number, size = 10, f = font, color = INK) =>
    page.drawText(clean(t), { x, y, size, font: f, color });
  const footer = (page: PDFPage, n: number, total: number) => {
    page.drawLine({ start: { x: M, y: 32 }, end: { x: A4[0] - M, y: 32 }, thickness: 0.5, color: LINE });
    text(page, `${company} · Zone check report · zones from DigitalSky (digitalsky.aai.aero), AAI`, M, 20, 8, font, MUTED);
    const pageNo = `Page ${n} of ${total}`;
    text(page, pageNo, A4[0] - M - font.widthOfTextAtSize(pageNo, 8), 20, 8, font, MUTED);
  };
  const badge = (page: PDFPage, z: Zone, x: number, y: number) => {
    const w = bold.widthOfTextAtSize(ZONE[z].label, 9) + 16;
    page.drawRectangle({ x, y: y - 4, width: w, height: 16, color: ZONE[z].color });
    text(page, ZONE[z].label, x + 8, y, 9, bold, rgb(1, 1, 1));
    return w;
  };


  // Cover: every place at a glance.
  if (entries.length > 1) {
    const page = pdf.addPage(A4);
    let y = A4[1] - M - 10;
    text(page, "Zone check report", M, y, 22, bold);
    y -= 20;
    text(page, `${company} · made ${when.format(made)} IST · ${entries.length} places`, M, y, 10, font, MUTED);
    const ev = entries[0].event;
    if (ev?.client || ev?.when) {
      y -= 18;
      text(page, [ev.client ? `Client: ${ev.client}` : "", ev.when ? `Event: ${ev.when}` : ""].filter(Boolean).join("   ·   "), M, y, 11, bold);
    }
    y -= 26;
    const tally = (["red", "yellow", "green"] as Zone[]).map((z) => `${entries.filter((e) => e.zone === z).length} ${z}`).join("   ·   ");
    text(page, tally, M, y, 11, bold);
    y -= 24;
    const cols = [M, M + 24, M + 250, M + 395];
    text(page, "#", cols[0], y, 9, bold, MUTED);
    text(page, "Place", cols[1], y, 9, bold, MUTED);
    text(page, "Coordinates", cols[2], y, 9, bold, MUTED);
    text(page, "Zone", cols[3], y, 9, bold, MUTED);
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 0.5, color: LINE });
    entries.forEach((e, i) => {
      y -= 20;
      if (y < 60) return; // the detail pages still have every place
      text(page, String(i + 1), cols[0], y, 9);
      const name = wrap(e.label || "Unnamed point", font, 9, 215)[0];
      text(page, name, cols[1], y, 9);
      text(page, `${e.lat.toFixed(6)}, ${e.lon.toFixed(6)}`, cols[2], y, 9);
      badge(page, e.zone, cols[3], y);
    });
  }

  for (const [i, e] of entries.entries()) {
    let page = pdf.addPage(A4);
    const width = A4[0] - 2 * M;
    let y = A4[1] - M - 6;
    text(page, entries.length > 1 ? `${i + 1}. Zone check` : "Zone check", M, y, 10, bold, MUTED);
    y -= 14;

    // The answer first, big: a full-width band in the zone's colour.
    const band = 74;
    page.drawRectangle({ x: M, y: y - band, width, height: band, color: ZONE[e.zone].color });
    const big = 38;
    const label = ZONE[e.zone].label;
    text(page, label, M + (width - bold.widthOfTextAtSize(label, big)) / 2, y - 44, big, bold, rgb(1, 1, 1));
    const meaning = clean(ZONE[e.zone].meaning);
    text(page, meaning, M + (width - font.widthOfTextAtSize(meaning, 10)) / 2, y - 64, 10, font, rgb(1, 1, 1));
    y -= band + 24;

    for (const line of wrap(e.label || `${e.lat.toFixed(6)}, ${e.lon.toFixed(6)}`, bold, 16, width).slice(0, 2)) {
      text(page, line, M, y, 16, bold);
      y -= 19;
    }
    text(page, `${e.lat.toFixed(6)}, ${e.lon.toFixed(6)}`, M, y + 2, 10, font, MUTED);
    y -= 12;

    // The map, with the zones, the pin and the caption already on it.
    const png = await pdf.embedPng(e.image);
    const h = (png.height / png.width) * width;
    page.drawImage(png, { x: M, y: y - h, width, height: h });
    y -= h + 22;

    const rows: Array<[string, string]> = [
      ...(e.event?.client ? ([["Client", e.event.client]] as Array<[string, string]>) : []),
      ...(e.event?.when ? ([["Event", e.event.when]] as Array<[string, string]>) : []),
      ["Coordinates", `${e.lat.toFixed(6)}, ${e.lon.toFixed(6)}`],
      ["In degrees", `${dms(e.lat, "N", "S")}, ${dms(e.lon, "E", "W")}`],
      ["Checked", area(e.radius)],
      ...(e.radius > 0
        ? ([["Spots checked", `${e.samples.length}: ${e.counts.red} red · ${e.counts.yellow} yellow · ${e.counts.green} green${e.failed ? ` · ${e.failed} no answer` : ""}`]] as Array<[string, string]>)
        : []),
      ["Checked on", `${when.format(e.checkedAt)} IST`],
      ["Google Maps", `https://www.google.com/maps?q=${e.lat.toFixed(6)},${e.lon.toFixed(6)}`],
    ];
    for (const [k, v] of rows) {
      if (k) text(page, k, M, y, 9, bold, MUTED);
      const lines = wrap(v, font, 10, width - 100);
      for (const [n, line] of lines.entries()) {
        text(page, line, M + 100, y, 10);
        y -= n === lines.length - 1 ? 16 : 13;
      }
    }
    y -= 6;
    text(page, "Restricted areas", M, y, 9, bold, MUTED);
    if (e.details.length === 0) {
      text(page, "None — not inside any restricted area on the DigitalSky map.", M + 100, y, 10);
      y -= 16;
    } else {
      for (const d of e.details) {
        for (const [k, line] of wrap(d, font, 10, width - 112).entries()) {
          if (y < 50) break;
          text(page, `${k === 0 ? "•" : " "} ${line}`, M + 100, y, 10);
          y -= 14;
        }
      }
    }
    y -= 10;

    // The weather at the event, laid out like the Zone Map's weather card.
    if (e.weather) {
      const w = e.weather;
      const hours = w.hours.slice(0, 11);
      const note = weatherNote(w);
      const noteLines = note ? wrap(note, font, 8.5, width - 20) : [];
      const need = 18 + 50 + (note ? noteLines.length * 11 + 12 : 0) + 52 + 18 + 18 * (hours.length + 1) + 16;
      if (y - need < 50) {
        page = pdf.addPage(A4);
        y = A4[1] - M - 6;
      }
      y -= 4;
      text(page, "WEATHER AT THE EVENT", M, y, 9, bold, MUTED);
      text(page, "Open-Meteo", M + width - font.widthOfTextAtSize("Open-Meteo", 8), y, 8, font, MUTED);
      y -= 10;
      // Verdict banner
      const v = VERDICT_PDF[w.verdict.level];
      page.drawRectangle({ x: M, y: y - 44, width, height: 44, color: v.bg });
      text(page, (e.event?.weather?.label ?? "").toUpperCase(), M + 12, y - 22, 17, bold, v.fg);
      text(page, w.verdict.reasons.join(" · "), M + 12, y - 36, 8.5, font, v.fg);
      y -= 52;
      if (note) {
        const h = noteLines.length * 11 + 8;
        page.drawRectangle({ x: M, y: y - h, width, height: h, color: rgb(1, 0.98, 0.92) });
        noteLines.forEach((line, n) => text(page, line, M + 10, y - 12 - n * 11, 8.5, font, rgb(0.57, 0.25, 0.05)));
        y -= h + 6;
      }
      // Six tiles
      const tiles = weatherTiles(w);
      const gap = 6;
      const tw = (width - gap * (tiles.length - 1)) / tiles.length;
      tiles.forEach(([k, val], n) => {
        const x = M + n * (tw + gap);
        page.drawRectangle({ x, y: y - 42, width: tw, height: 42, color: TILE, borderColor: SOFT, borderWidth: 0.5 });
        text(page, k, x + (tw - font.widthOfTextAtSize(clean(k), 7.5)) / 2, y - 14, 7.5, font, MUTED);
        text(page, val, x + (tw - bold.widthOfTextAtSize(clean(val), 12)) / 2, y - 32, 12, bold);
      });
      y -= 54;
      text(page, weatherSummary(w), M, y, 8.5, font, MUTED);
      y -= 10;
      // Hours table
      const cols = [M + 10, M + width * 0.45, M + width * 0.7, M + width - 10];
      const row = 18;
      const tableH = row * (hours.length + 1);
      page.drawRectangle({ x: M, y: y - tableH, width, height: tableH, borderColor: SOFT, borderWidth: 0.75 });
      page.drawRectangle({ x: M, y: y - row, width, height: row, color: TILE });
      const right = (t: string, x: number, yy: number, f: PDFFont, size: number, color = INK) => text(page, t, x - f.widthOfTextAtSize(clean(t), size), yy, size, f, color);
      text(page, "Time", cols[0], y - 12.5, 8.5, font, MUTED);
      right("Wind km/h", cols[1], y - 12.5, font, 8.5, MUTED);
      right("Gust km/h", cols[2], y - 12.5, font, 8.5, MUTED);
      right("Rain", cols[3], y - 12.5, font, 8.5, MUTED);
      hours.forEach((h, n) => {
        const top = y - row * (n + 1);
        const isSel = h.time === w.time;
        if (isSel) page.drawRectangle({ x: M, y: top - row, width, height: row, color: SOFT });
        else page.drawLine({ start: { x: M, y: top }, end: { x: M + width, y: top }, thickness: 0.5, color: SOFT });
        const f = isSel ? bold : font;
        const [t, wind, gust, rain] = hourCells(h);
        text(page, t, cols[0], top - 12.5, 9, f);
        right(wind, cols[1], top - 12.5, f, 9);
        right(gust, cols[2], top - 12.5, f, 9);
        right(rain, cols[3], top - 12.5, f, 9);
      });
      y -= tableH + 16;
    }

    if (y > 60) {
      for (const line of wrap(
        "Checked on DigitalSky's airspace map, which can change. Confirm on digitalsky.aai.aero and apply for permission there before any flight.",
        font,
        8,
        width,
      )) {
        text(page, line, M, y, 8, font, MUTED);
        y -= 11;
      }
    }
  }
  // Footers last, once the weather has settled how many pages there are.
  const pages = pdf.getPages();
  pages.forEach((p, n) => footer(p, n + 1, pages.length));
  return pdf.save();
}
