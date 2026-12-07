/** Reads a work order PDF laid out like the Patel Family one back into an
 *  editable work order: the title block, the parties, the five numbered
 *  sections, the value and payment terms, the note, the sign-off and the
 *  footer. It works from the positions of the words on the page, so it needs
 *  a PDF with real text (not a scan). Anything it can't find is left as the
 *  new-work-order default, ready to type in. */

import {
  WorkOrderBullet,
  WorkOrderDetail,
  WorkOrderDraft,
  emptyWorkOrder,
  footerText,
} from "./work-orders";

/** One piece of text off a page, top-left origin, in points. */
export interface PdfWord {
  text: string;
  x: number;
  /** Baseline, measured down from the top of the first page. */
  y: number;
  w: number;
  size: number;
}

interface Row {
  /** Every word on the line. */
  all: string;
  left: string;
  right: string;
  /** The text runs across the middle of the page, like a paragraph. */
  full: boolean;
}

const BULLET = /^[•●▪◦·]\s*/;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

function join(words: PdfWord[]): string {
  let out = "";
  let end = -Infinity;
  for (const w of words) {
    const gap = w.x - end;
    if (out && gap > w.size * 0.15 && !out.endsWith(" ") && !w.text.startsWith(" ")) out += " ";
    out += w.text;
    end = w.x + w.w;
  }
  return tidy(out);
}

/** Words grouped into lines, each split at the middle of the page. */
export function toRows(words: PdfWord[], pageWidth: number): Row[] {
  const mid = pageWidth / 2;
  const sorted = words.filter((w) => w.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: PdfWord[][] = [];
  for (const word of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - word.y) < Math.max(2, word.size * 0.4)) line.push(word);
    else lines.push([word]);
  }
  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    const left = line.filter((w) => w.x < mid - 6);
    const right = line.filter((w) => w.x >= mid - 6);
    const full = left.length > 0 && Math.max(...left.map((w) => w.x + w.w)) > mid + 6;
    return { all: join(line), left: full ? join(line) : join(left), right: full ? "" : join(right), full };
  });
}

/** Small capital labels: letters, and none of them lower case. */
const isLabel = (s: string) => /[A-Z]/.test(s) && !/[a-z]/.test(s);
const isLabelRow = (r: Row) => isLabel(r.left + r.right) && !r.full;

/** A shaded table: label rows, each followed by the values under them. */
function readGrid(rows: Row[]): { label: string; value: string; wide: boolean }[] {
  const cells: { label: string; value: string; wide: boolean }[] = [];
  let left: (typeof cells)[number] | null = null;
  let right: (typeof cells)[number] | null = null;
  for (const r of rows) {
    if (isLabelRow(r)) {
      left = r.left ? { label: r.left, value: "", wide: !r.right } : null;
      right = r.right ? { label: r.right, value: "", wide: false } : null;
      if (left) cells.push(left);
      if (right) cells.push(right);
      continue;
    }
    const add = (cell: typeof left, text: string) => {
      if (cell && text) cell.value = tidy(`${cell.value} ${text}`);
    };
    if (r.full) add(left ?? right, r.all);
    else {
      add(left, r.left);
      add(right ?? (r.left ? null : left), r.right);
    }
  }
  return cells;
}

/** Bullet lines; a line without a bullet carries on the one before. */
function readBullets(texts: string[], prefix: string): WorkOrderBullet[] {
  const out: WorkOrderBullet[] = [];
  for (const text of texts) {
    if (!text) continue;
    if (BULLET.test(text) || out.length === 0) {
      out.push({ id: `${prefix}-${out.length + 1}`, text: tidy(text.replace(BULLET, "")) });
    } else {
      out[out.length - 1].text = tidy(`${out[out.length - 1].text} ${text}`);
    }
  }
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const after = (s: string, re: RegExp) => s.match(re)?.[1]?.trim() ?? null;

/** The work order on the page, over a new work order's defaults. */
export function parseWorkOrder(words: PdfWord[], pageWidth: number, number: string): WorkOrderDraft {
  const rows = toRows(words, pageWidth);
  const draft = emptyWorkOrder(number);

  // "01 EVENT AND SERVICE DETAILS" … "05 TERMS AND CONDITIONS"
  const start: Record<number, number> = {};
  rows.forEach((r, i) => {
    const m = r.all.match(/^0?([1-5])\s+([A-Z][A-Z &/,-]+)$/);
    if (m && start[Number(m[1])] === undefined) start[Number(m[1])] = i;
  });
  if (Object.keys(start).length < 3) {
    throw new Error(
      "This PDF doesn't read like a work order in the Flybit layout (sections 01 to 05 weren't found). Scanned PDFs have no text to read.",
    );
  }
  const section = (n: number): Row[] => {
    if (start[n] === undefined) return [];
    const next = [n + 1, n + 2, n + 3, n + 4].map((k) => start[k]).find((v) => v !== undefined);
    return rows.slice(start[n] + 1, next ?? rows.length);
  };

  /* Title block and parties. */
  const head = rows.slice(0, Math.min(...Object.values(start)));
  const partiesAt = head.findIndex((r) => /^ISSUED\b/i.test(r.left) || /^ISSUED\b/i.test(r.right));
  const top = (partiesAt >= 0 ? head.slice(0, partiesAt) : head.slice(0, 3)).map((r) => r.all).filter(Boolean);
  if (top[0]) draft.clientName = top[0];
  if (top[1]) draft.title = top[1];
  if (top[2]) draft.subtitle = top.slice(2).join(" ");
  if (partiesAt >= 0) {
    for (const cell of readGrid(head.slice(partiesAt))) {
      if (/issued by|client/i.test(cell.label)) draft.issuedBy = cell.value;
      else if (/issued to|provider/i.test(cell.label)) draft.issuedTo = cell.value || draft.issuedTo;
      else if (/date/i.test(cell.label)) draft.issueDate = cell.value;
    }
  }

  /* 01 Event and service details. */
  const details: WorkOrderDetail[] = readGrid(section(1)).map((cell, i) => ({
    id: `d-${i + 1}`,
    label: cap(cell.label),
    value: cell.value,
    ...(cell.wide ? { wide: true } : {}),
  }));
  if (details.length) draft.details = details;

  /* 02 Scope: the paragraph, then two columns of items. */
  const scopeRows = section(2);
  const firstItem = scopeRows.findIndex((r) => BULLET.test(r.left) || BULLET.test(r.right) || BULLET.test(r.all));
  const introRows = firstItem >= 0 ? scopeRows.slice(0, firstItem) : scopeRows;
  if (introRows.length) draft.scopeIntro = tidy(introRows.map((r) => r.all).join(" "));
  if (firstItem >= 0) {
    const itemRows = scopeRows.slice(firstItem);
    const leftItems = readBullets(itemRows.map((r) => (r.full ? r.all : r.left)), "s");
    const rightItems = readBullets(itemRows.map((r) => (r.full ? "" : r.right)), "s");
    const scope = [...leftItems, ...rightItems].map((b, i) => ({ ...b, id: `s-${i + 1}` }));
    if (scope.length) draft.scope = scope;
  }

  /* 03 Requirements. */
  const requirements = readBullets(section(3).map((r) => r.all), "r");
  if (requirements.length) draft.requirements = requirements;

  /* 04 Deliverable. */
  const deliverable = tidy(section(4).map((r) => r.all).join(" "));
  if (deliverable) draft.deliverable = deliverable;

  /* 05 Terms, the value and payment terms, the note, the sign-off, the footer. */
  const last = section(5);
  const moneyAt = last.findIndex((r) => isLabelRow(r) && /VALUE|PAYMENT/.test(r.left + r.right));
  const termRows = moneyAt >= 0 ? last.slice(0, moneyAt) : last;
  const terms = readBullets(termRows.map((r) => r.all), "t");
  if (terms.length) draft.terms = terms;

  if (moneyAt >= 0) {
    const labels = last[moneyAt];
    const values = last[moneyAt + 1];
    if (values) {
      const valueText = values.full ? values.all : values.left;
      if (/VALUE/.test(labels.left)) draft.value = valueText;
      if (/PAYMENT/.test(labels.right)) draft.paymentTerms = values.right;
    }
    const rest = last.slice(moneyAt + 2);

    // The footer is the last line: "PATEL FAMILY | WORK ORDER FOR …".
    let body = rest;
    const tail = rest[rest.length - 1];
    if (tail && /WORK ORDER|\|/.test(tail.all) && !/[a-z]/.test(tail.all)) {
      body = rest.slice(0, -1);
      const footer = tail.all.replace(/\s*\|\s*/g, "  |  ");
      const auto = footerText({ ...draft, footer: "" });
      draft.footer = tidy(footer) === tidy(auto) ? "" : footer;
    }

    const signAt = body.findIndex((r) => /^FOR\b/.test(r.left) || /^ACCEPTED\b/.test(r.right));
    const noteRows = signAt >= 0 ? body.slice(0, signAt) : body;
    const note = tidy(noteRows.map((r) => r.all).join(" "));
    if (note) draft.closingNote = note;
    if (signAt >= 0) {
      const sign = body[signAt];
      if (sign.left) draft.clientSignFor = sign.left;
      if (sign.right) draft.providerSignFor = sign.right;
      for (const r of body.slice(signAt + 1)) {
        const clientName = after(r.left, /^Name\s*:\s*(.*)$/i);
        const clientDate = after(r.left, /^Date\s*:\s*(.*)$/i);
        const providerName = after(r.right, /^Name[^:]*:\s*(.*)$/i);
        const providerDate = after(r.right, /^Date\s*:\s*(.*)$/i);
        if (clientName !== null) draft.clientSignName = clientName;
        if (clientDate !== null) draft.clientSignDate = clientDate;
        if (providerName !== null) draft.providerSignName = providerName;
        if (providerDate !== null) draft.providerSignDate = providerDate;
      }
    }
  }

  return { ...draft, status: "issued" };
}

/** Reads an uploaded PDF in the browser and hands back the work order on it. */
export async function readWorkOrderPdf(file: File, number: string): Promise<WorkOrderDraft> {
  const { openPdf } = await import("./pdf-editor/pdfjs");
  const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
  const words: PdfWord[] = [];
  let offset = 0;
  let width = 595;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    width = vp.width;
    const content = await page.getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || !item.str) continue;
      const t = item.transform;
      words.push({ text: item.str, x: t[4], y: offset + vp.height - t[5], w: item.width, size: Math.hypot(t[2], t[3]) });
    }
    offset += vp.height;
  }
  await doc.destroy();
  return parseWorkOrder(words, width, number);
}
