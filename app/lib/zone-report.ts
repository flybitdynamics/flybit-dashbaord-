import "server-only";

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Zone } from "./types";
import type { AreaCheck } from "./zone-area";

/* The Zone Map's printable report: a cover page listing every place and its
 * zone, then one page per place with the map image (zones drawn on it), the
 * coordinates in both forms, what was checked and every restricted area
 * DigitalSky named. */

export interface ReportEntry extends AreaCheck {
  label: string;
  image: Buffer;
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

  const total = entries.length + (entries.length > 1 ? 1 : 0);
  let pageNo = 0;

  // Cover: every place at a glance.
  if (entries.length > 1) {
    const page = pdf.addPage(A4);
    pageNo++;
    let y = A4[1] - M - 10;
    text(page, "Zone check report", M, y, 22, bold);
    y -= 20;
    text(page, `${company} · made ${when.format(made)} IST · ${entries.length} places`, M, y, 10, font, MUTED);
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
    footer(page, pageNo, total);
  }

  for (const [i, e] of entries.entries()) {
    const page = pdf.addPage(A4);
    pageNo++;
    const width = A4[0] - 2 * M;
    let y = A4[1] - M - 6;
    text(page, entries.length > 1 ? `${i + 1}. Zone check` : "Zone check", M, y, 10, bold, MUTED);
    y -= 22;
    for (const line of wrap(e.label || `${e.lat.toFixed(6)}, ${e.lon.toFixed(6)}`, bold, 17, width).slice(0, 2)) {
      text(page, line, M, y, 17, bold);
      y -= 20;
    }
    const bw = badge(page, e.zone, M, y);
    text(page, ZONE[e.zone].meaning, M + bw + 10, y, 9, font, MUTED);
    y -= 16;

    // The map, with the zones, the pin and the caption already on it.
    const png = await pdf.embedPng(e.image);
    const h = (png.height / png.width) * width;
    page.drawImage(png, { x: M, y: y - h, width, height: h });
    y -= h + 22;

    const rows: Array<[string, string]> = [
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
      text(page, k, M, y, 9, bold, MUTED);
      text(page, v, M + 100, y, 10);
      y -= 16;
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
    footer(page, pageNo, total);
  }
  return pdf.save();
}
