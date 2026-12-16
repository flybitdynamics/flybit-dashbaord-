"use client";

import { useState } from "react";
import { ZONE_LOOK, type ZoneCheckItem } from "./zones";

/* One checked place: the big zone banner with download buttons, the place,
 * its coordinates and what DigitalSky found. Also the area-size picker. */

export const RADII = [
  { value: 0, label: "Just the point" },
  { value: 200, label: "200 m around" },
  { value: 500, label: "500 m around" },
  { value: 1000, label: "1 km around" },
  { value: 2000, label: "2 km around" },
];

export const fmt = (n: number) => n.toFixed(6);
export const radiusText = (r: number) => (r === 0 ? "Point" : r >= 1000 ? `Area · ${r / 1000} km around` : `Area · ${r} m around`);

export function RadiusPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-neutral-600">
      <span>Check</span>
      <select
        className="flex-1 rounded-md border border-neutral-300 px-2 py-1.5 text-sm"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {RADII.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ResultRow({
  item,
  selected,
  onShow,
  onRecheck,
  onRemove,
  exporting,
  onScreenshot,
  onPdf,
}: {
  item: ZoneCheckItem;
  selected: boolean;
  onShow: () => void;
  onRecheck: () => void;
  onRemove: () => void;
  /** This row's export in progress, or "other" while another runs. */
  exporting: "img" | "pdf" | "other" | null;
  onScreenshot: () => void;
  onPdf: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const coords = `${fmt(item.lat)}, ${fmt(item.lon)}`;
  const look = item.zone ? ZONE_LOOK[item.zone] : null;
  const sampled = item.counts ? item.counts.red + item.counts.yellow + item.counts.green : 0;

  return (
    <li
      id={`zc-${item.id}`}
      className={`border-b border-neutral-100 px-3 py-3 last:border-0 ${selected ? "bg-neutral-50" : ""}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* The answer, big enough to read at a glance. */}
            <div
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 ${
                look ? look.badge : item.status === "checking" ? "animate-pulse bg-blue-100 text-blue-800" : "bg-neutral-200 text-neutral-700"
              }`}
            >
              <span className="min-w-0 text-2xl font-extrabold uppercase leading-none tracking-wide">
                {look ? look.label : item.status === "checking" ? "Checking…" : "Not checked"}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {item.status === "done" && (
                  <>
                    <BannerButton
                      label="Screenshot"
                      title="Download the map image with the zones drawn on it"
                      busy={exporting === "img"}
                      disabled={!!exporting}
                      onClick={onScreenshot}
                      icon={
                        <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                          <path d="M3 6.5h3l1.4-2h5.2l1.4 2h3V16H3z" />
                          <circle cx="10" cy="11" r="2.8" />
                        </svg>
                      }
                    />
                    <BannerButton
                      label="PDF"
                      title="Download a PDF of this check to print"
                      busy={exporting === "pdf"}
                      disabled={!!exporting}
                      onClick={onPdf}
                      icon={
                        <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
                          <path d="M5 2.5h7l3.5 3.5v11.5H5z" />
                          <path d="M12 2.5V6h3.5M10 9v5.5M7.8 12.3 10 14.5l2.2-2.2" />
                        </svg>
                      }
                    />
                  </>
                )}
              </div>
            </div>
          </div>
          <button type="button" onClick={onShow} className="mt-1 block max-w-full truncate text-left text-sm font-medium text-neutral-900 hover:underline">
            {item.label || coords}
          </button>
          <button
            type="button"
            title="Copy coordinates"
            onClick={() => {
              void navigator.clipboard?.writeText(coords).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              });
            }}
            className="font-mono text-[11px] text-neutral-500 hover:text-neutral-900"
          >
            {copied ? "Copied" : coords}
          </button>
          <span className="ml-2 text-[11px] text-neutral-400">{radiusText(item.radius)}</span>
        </div>
        <button type="button" onClick={onRemove} title="Remove" className="px-1 text-neutral-400 hover:text-red-600">
          ✕
        </button>
      </div>

      {look && <p className="mt-1.5 text-xs font-medium text-neutral-700">{look.text}</p>}
      {item.radius > 0 && item.counts && (
        <p className="mt-1 text-xs text-neutral-500">
          {sampled} spots checked: {item.counts.red} red · {item.counts.yellow} yellow · {item.counts.green} green
          {item.failed ? ` · ${item.failed} no answer` : ""}
        </p>
      )}
      {item.details && item.details.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-neutral-700">
          {item.details.slice(0, 4).map((d) => (
            <li key={d}>{d}</li>
          ))}
          {item.details.length > 4 && <li className="list-none text-neutral-400">and {item.details.length - 4} more</li>}
        </ul>
      )}
      {item.error && <p className="mt-1.5 text-xs text-red-600">{item.error}</p>}

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <button type="button" onClick={onShow} className="text-neutral-600 hover:text-neutral-900">
          Show on map
        </button>
        {item.status !== "checking" && (
          <button type="button" onClick={onRecheck} className="text-neutral-600 hover:text-neutral-900">
            Check again
          </button>
        )}
        <a
          href={`https://www.google.com/maps?q=${item.lat},${item.lon}`}
          target="_blank"
          rel="noreferrer"
          className="text-neutral-600 hover:text-neutral-900"
        >
          Google Maps ↗
        </a>
      </div>
    </li>
  );
}

/** A small icon button on the coloured zone banner; it takes the banner's text colour. */
function BannerButton({
  label,
  title,
  icon,
  busy,
  disabled,
  onClick,
}: {
  label: string;
  title: string;
  icon: React.ReactNode;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className="flex flex-col items-center gap-0.5 rounded-md bg-white/20 px-2 py-1 text-[10px] font-semibold leading-none hover:bg-white/35 disabled:opacity-50"
    >
      {busy ? <span className="size-[18px] animate-spin rounded-full border-2 border-current border-t-transparent" /> : icon}
      {busy ? "…" : label}
    </button>
  );
}
