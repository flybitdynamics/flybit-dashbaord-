/* A closing page for an images-to-PDF document: the company logo, name and
 * contact details, centred on a plain white page. */

import type { Settings } from "../types";
import { CSS_FAMILY, EditObj, LINE, PageRef, blankPage, uid } from "./model";

const LOGO = "/logo-on-light.png";

async function logoDataUrl(): Promise<{ src: string; w: number; h: number } | null> {
  try {
    const blob = await (await fetch(LOGO)).blob();
    const src = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    const img = new Image();
    img.src = src;
    await img.decode();
    return { src, w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  }
}

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, size: number, bold: boolean): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * size * 0.5;
  measureCtx.font = `${bold ? "bold " : ""}${size}px ${CSS_FAMILY.helvetica}`;
  return measureCtx.measureText(text).width;
}

export async function companyPage(W: number, H: number, s: Settings): Promise<{ page: PageRef; objects: EditObj[] }> {
  const page = blankPage(W, H);
  const objects: EditObj[] = [];
  const short = Math.min(W, H);
  const nameSize = Math.max(16, Math.min(30, short * 0.045));
  const lineSize = Math.round(nameSize * 0.6 * 10) / 10;
  const address = [s.companyAddressLine1, s.companyAddressLine2].map((l) => l.trim()).filter(Boolean);
  const contact = [
    s.companyPhone && `Phone: ${s.companyPhone}`,
    (s.letterheadEmail || s.companyEmail) && `Email: ${s.letterheadEmail || s.companyEmail}`,
    s.website && s.website,
  ].filter(Boolean) as string[];

  const logo = await logoDataUrl();
  const logoW = logo ? Math.min(W * 0.45, 280) : 0;
  const logoH = logo ? (logoW * logo.h) / logo.w : 0;
  const gap = nameSize * 0.9;
  const lineH = lineSize * LINE * 1.15;
  const total =
    (logo ? logoH + gap * 1.4 : 0) + nameSize * LINE + gap + contact.length * lineH + (address.length ? gap * 0.6 + address.length * lineH : 0);
  let y = (H - total) / 2;

  if (logo) {
    objects.push({ id: uid(), pageId: page.id, kind: "image", src: logo.src, x: (W - logoW) / 2, y, w: logoW, h: logoH, opacity: 1 });
    y += logoH + gap * 1.4;
  }

  const text = (t: string, size: number, bold: boolean, color: string) => {
    objects.push({
      id: uid(),
      pageId: page.id,
      kind: "text",
      x: (W - textWidth(t, size, bold)) / 2,
      y,
      text: t,
      size,
      family: "helvetica",
      bold,
      italic: false,
      color,
      opacity: 1,
    });
  };

  text(s.companyName, nameSize, true, "#111827");
  y += nameSize * LINE + gap * 0.45;
  // A short rule between the name and the details.
  const ruleW = Math.min(W * 0.3, 160);
  objects.push({ id: uid(), pageId: page.id, kind: "rect", x: (W - ruleW) / 2, y, w: ruleW, h: 1.2, fill: "#0ea5e9", stroke: null, strokeWidth: 0, opacity: 1 });
  y += gap * 0.55;
  for (const l of contact) {
    text(l, lineSize, false, "#374151");
    y += lineH;
  }
  if (address.length) {
    y += gap * 0.6;
    for (const l of address) {
      text(l, lineSize, false, "#6b7280");
      y += lineH;
    }
  }
  return { page, objects };
}
