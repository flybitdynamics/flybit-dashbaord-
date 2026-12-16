"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Zone } from "@/app/lib/types";
import { ZONE_LOOK, parseLine, samplePoints, worse, type ZoneCheckItem } from "./zones";
import { PlaceSearch, type Place } from "./PlaceSearch";

/* The Zone Map: a street or satellite map with DigitalSky's red and yellow
 * zones drawn over it. Check a point or an area by typing coordinates
 * (several at once), searching for a place, or clicking the map. Every
 * answer comes from DigitalSky's own lookup, not from the drawn shapes. */

const STORE = "flybit_zone_checks";
const RADII = [
  { value: 0, label: "Just the point" },
  { value: 200, label: "200 m around" },
  { value: 500, label: "500 m around" },
  { value: 1000, label: "1 km around" },
  { value: 2000, label: "2 km around" },
];

type Entry = { label: string; lat: number; lon: number };
/** Leaflet has no types here (see leaflet.d.ts). */
type LMap = ReturnType<typeof L.map>;
type LLayer = ReturnType<typeof L.tileLayer>;
type Sample = { lat: number; lon: number; zone?: Zone; details?: string[]; error?: string };

function loadSaved(): ZoneCheckItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "[]") as ZoneCheckItem[];
    // A check cut short by closing the page can't finish now.
    return Array.isArray(raw) ? raw.filter((i) => i.status !== "checking") : [];
  } catch {
    return [];
  }
}

const fmt = (n: number) => n.toFixed(6);
const radiusText = (r: number) => (r === 0 ? "Point" : r >= 1000 ? `Area · ${r / 1000} km around` : `Area · ${r} m around`);

async function checkItem(item: ZoneCheckItem): Promise<Partial<ZoneCheckItem>> {
  const points = samplePoints(item.lat, item.lon, item.radius);
  const res = await fetch("/api/zone-check/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ points }),
  });
  const body = (await res.json().catch(() => ({}))) as { results?: Sample[]; error?: string };
  if (!res.ok || !body.results) return { status: "error", error: body.error ?? `The check failed (${res.status}).` };

  const counts: Record<Zone, number> = { green: 0, yellow: 0, red: 0 };
  let zone: Zone | undefined;
  let failed = 0;
  const details = new Set<string>();
  for (const s of body.results) {
    if (!s.zone) {
      failed++;
      continue;
    }
    counts[s.zone]++;
    zone = zone ? worse(zone, s.zone) : s.zone;
    s.details?.forEach((d) => details.add(d));
  }
  const samples = body.results.map((s) => ({ lat: s.lat, lon: s.lon, zone: s.zone }));
  if (!zone) return { status: "error", error: body.results[0]?.error ?? "DigitalSky did not answer.", samples };
  return { status: "done", zone, counts, failed, details: Array.from(details), samples, error: undefined };
}

export function ZoneMapView() {
  const [items, setItems] = useState<ZoneCheckItem[]>(loadSaved);
  const [mode, setMode] = useState<"coords" | "place">("coords");
  const [coordsText, setCoordsText] = useState("");
  const [coordsError, setCoordsError] = useState("");
  const [radius, setRadius] = useState(0);
  const [base, setBase] = useState<"street" | "satellite">("street");
  const [showZones, setShowZones] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  /** What is being exported right now: an item id with "img"/"pdf", or "all". */
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportError, setExportError] = useState("");

  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layers = useRef<{ street: LLayer; satellite: LLayer; labels: LLayer; zones: LLayer; drawn: LLayer } | null>(null);
  const clickCheck = useRef<(lat: number, lon: number) => void>(() => {});

  // Keep the list between visits.
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(items.slice(0, 100)));
    } catch {
      /* private window */
    }
  }, [items]);

  // The map itself, made once.
  useEffect(() => {
    if (!mapEl.current) return;
    const m = L.map(mapEl.current, { zoomControl: true, minZoom: 4, maxZoom: 20 }).setView([22.6, 79.5], 5);
    const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution: "© OpenStreetMap contributors",
    });
    const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 20,
      maxNativeZoom: 18,
      attribution: "Imagery © Esri",
    });
    const labels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 20,
      maxNativeZoom: 18,
      zIndex: 3,
    });
    const zones = L.tileLayer("/api/zones/tile/{z}/{x}/{y}", {
      minZoom: 5,
      maxZoom: 20,
      zIndex: 5,
      attribution: "Zones: DigitalSky (AAI)",
    });
    const drawn = L.layerGroup().addTo(m);
    street.addTo(m);
    zones.addTo(m);
    m.on("click", (e: { latlng: { lat: number; lng: number } }) => clickCheck.current(e.latlng.lat, e.latlng.lng));
    map.current = m;
    layers.current = { street, satellite, labels, zones, drawn };
    return () => {
      m.remove();
      map.current = null;
      layers.current = null;
    };
  }, []);

  // Base map and zone overlay switches.
  useEffect(() => {
    const m = map.current;
    const l = layers.current;
    if (!m || !l) return;
    const sat = base === "satellite";
    for (const [layer, on] of [[l.street, !sat], [l.satellite, sat], [l.labels, sat], [l.zones, showZones]] as const) {
      if (on && !m.hasLayer(layer)) layer.addTo(m);
      if (!on && m.hasLayer(layer)) m.removeLayer(layer);
    }
    if (sat) l.street.bringToBack();
  }, [base, showZones]);

  // Draw every check.
  useEffect(() => {
    const l = layers.current;
    if (!l) return;
    l.drawn.clearLayers();
    for (const item of items) {
      const color = item.zone ? ZONE_LOOK[item.zone].color : item.status === "error" ? "#737373" : "#2563eb";
      const isSel = item.id === selected;
      if (item.radius > 0) {
        L.circle([item.lat, item.lon], {
          radius: item.radius,
          color,
          weight: isSel ? 3 : 2,
          dashArray: item.status === "checking" ? "6 6" : undefined,
          fillColor: color,
          fillOpacity: 0.08,
          interactive: false,
        }).addTo(l.drawn);
        for (const s of item.samples ?? []) {
          if (s.lat === item.lat && s.lon === item.lon) continue;
          L.circleMarker([s.lat, s.lon], {
            radius: 4,
            color: "#fff",
            weight: 1,
            fillColor: s.zone ? ZONE_LOOK[s.zone].color : "#737373",
            fillOpacity: 1,
            interactive: false,
          }).addTo(l.drawn);
        }
      }
      const name = item.label || `${fmt(item.lat)}, ${fmt(item.lon)}`;
      const state = item.zone ? ZONE_LOOK[item.zone].label : item.status === "checking" ? "Checking…" : "Could not check";
      L.circleMarker([item.lat, item.lon], {
        radius: isSel ? 10 : 8,
        color: "#fff",
        weight: 2.5,
        fillColor: color,
        fillOpacity: 1,
      })
        .bindTooltip(`<b>${name.replace(/</g, "&lt;")}</b><br>${state}`, { direction: "top", offset: [0, -8] })
        .on("click", (e: { originalEvent: Event }) => {
          L.DomEvent.stopPropagation(e.originalEvent);
          setSelected(item.id);
          document.getElementById(`zc-${item.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        })
        .addTo(l.drawn);
    }
  }, [items, selected]);

  function focus(item: Pick<ZoneCheckItem, "lat" | "lon" | "radius">) {
    const m = map.current;
    if (!m) return;
    if (item.radius > 0) m.fitBounds(L.latLng(item.lat, item.lon).toBounds(item.radius * 2.6), { maxZoom: 17 });
    else m.setView([item.lat, item.lon], Math.max(m.getZoom(), 14));
  }

  function run(entries: Entry[], r: number) {
    const fresh: ZoneCheckItem[] = entries.map((e) => ({
      id: crypto.randomUUID(),
      label: e.label,
      lat: e.lat,
      lon: e.lon,
      radius: r,
      status: "checking",
    }));
    setItems((prev) => [...fresh, ...prev]);
    setSelected(fresh[0]?.id ?? null);

    const m = map.current;
    if (m && fresh.length === 1) focus(fresh[0]);
    else if (m && fresh.length > 1) m.fitBounds(L.latLngBounds(fresh.map((f) => [f.lat, f.lon])).pad(0.2), { maxZoom: 15 });

    // Two at a time, so a long list doesn't swamp DigitalSky.
    let next = 0;
    const worker = async () => {
      while (next < fresh.length) {
        const item = fresh[next++];
        let patch: Partial<ZoneCheckItem>;
        try {
          patch = await checkItem(item);
        } catch {
          patch = { status: "error", error: "Could not reach the desk's server." };
        }
        setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...patch } : i)));
        if (!item.label) {
          fetch(`/api/geocode?lat=${item.lat}&lon=${item.lon}`)
            .then((r) => r.json())
            .then((j: { name?: string }) => {
              const label = j.name?.split(", ").slice(0, 3).join(", ");
              if (label) setItems((prev) => prev.map((i) => (i.id === item.id && !i.label ? { ...i, label } : i)));
            })
            .catch(() => {});
        }
      }
    };
    void Promise.all([worker(), worker()]);
  }

  // The map's click handler always uses the latest radius.
  useEffect(() => {
    clickCheck.current = (lat, lon) => run([{ label: "", lat, lon }], radius);
  });

  function submitCoords(e: FormEvent) {
    e.preventDefault();
    const lines = coordsText.split(/\n|;/).map((l) => l.trim()).filter(Boolean);
    const entries: Entry[] = [];
    const bad: string[] = [];
    for (const line of lines) {
      const p = parseLine(line);
      if (p) entries.push(p);
      else bad.push(line);
    }
    if (entries.length === 0) {
      setCoordsError("Enter at least one point as latitude, longitude — e.g. 23.0225, 72.5714.");
      return;
    }
    if (entries.length > 25) {
      setCoordsError("Check up to 25 points at a time.");
      return;
    }
    setCoordsError(bad.length ? `Skipped ${bad.length} line${bad.length > 1 ? "s" : ""} that had no coordinates: ${bad.slice(0, 2).join(" · ")}` : "");
    run(entries, radius);
  }

  function pickPlace(p: Place) {
    run([{ label: p.name, lat: p.lat, lon: p.lon }], radius);
    // Show the whole place when it's bigger than the checked area (a city, a lake).
    const m = map.current;
    if (m && p.bbox && radius === 0) {
      const [south, north, west, east] = p.bbox;
      if (north - south > 0.002 || east - west > 0.002) m.fitBounds([[south, west], [north, east]], { maxZoom: 17, padding: [30, 30] });
    }
  }

  const mapCentre = () => {
    const c = map.current?.getCenter();
    return c && map.current.getZoom() >= 8 ? { lat: c.lat, lon: c.lng } : null;
  };

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const fileName = (item: ZoneCheckItem | null, ext: string) => {
    const stem = item
      ? (item.label || `${fmt(item.lat)}_${fmt(item.lon)}`).replace(/[^\w\s.-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60)
      : `zone-report-${new Date().toISOString().slice(0, 10)}`;
    return `${stem || "zone-check"}.${ext}`;
  };

  /** The map image of one check, with the zones on it, as a PNG download. */
  async function screenshot(item: ZoneCheckItem) {
    setExporting(`${item.id}:img`);
    setExportError("");
    try {
      const res = await fetch("/api/zone-check/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: item.lat, lon: item.lon, radius: item.radius, label: item.label, base }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The screenshot failed.");
      save(await res.blob(), fileName(item, "png"));
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "The screenshot failed.");
    } finally {
      setExporting(null);
    }
  }

  /** The printable PDF: map images with zones, coordinates and findings. */
  async function report(list: ZoneCheckItem[], key: string) {
    if (list.length === 0) return;
    if (list.length > 15) {
      setExportError("A report can hold up to 15 places. Remove some, or make a PDF from each.");
      return;
    }
    setExporting(key);
    setExportError("");
    try {
      const res = await fetch("/api/zone-check/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base, checks: list.map((i) => ({ lat: i.lat, lon: i.lon, radius: i.radius, label: i.label })) }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The PDF failed.");
      const skipped = Number(res.headers.get("X-Skipped") ?? 0);
      save(await res.blob(), fileName(list.length === 1 ? list[0] : null, "pdf"));
      if (skipped) setExportError(`${skipped} place${skipped > 1 ? "s" : ""} could not be checked and ${skipped > 1 ? "were" : "was"} left out.`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "The PDF failed.");
    } finally {
      setExporting(null);
    }
  }

  function recheck(item: ZoneCheckItem) {
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    run([{ label: item.label, lat: item.lat, lon: item.lon }], item.radius);
  }

  const done = items.filter((i) => i.status === "done");
  const tally = (z: Zone) => done.filter((i) => i.zone === z).length;

  const tab = (on: boolean) =>
    `flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${on ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-500 hover:text-neutral-800"}`;
  const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900">Zone Map</h1>
          <p className="text-sm text-neutral-500">
            Is it a red, yellow or green zone? Type coordinates, search a place, or click the map. Answers come from DigitalSky (AAI).
          </p>
        </div>
        {done.length > 0 && (
          <div className="flex gap-2 text-xs">
            {(["red", "yellow", "green"] as Zone[]).map((z) => (
              <span key={z} className={`rounded-full px-2.5 py-1 font-medium ${ZONE_LOOK[z].badge}`}>
                {tally(z)} {ZONE_LOOK[z].label.toLowerCase()}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* Inputs and results */}
        <div className="flex min-h-0 flex-col gap-3 lg:h-[calc(100vh-10rem)]">
          <div className="rounded-xl border border-neutral-200 bg-white p-3">
            <div className="flex gap-1 rounded-lg bg-neutral-100 p-1">
              <button type="button" className={tab(mode === "coords")} onClick={() => setMode("coords")}>
                Coordinates
              </button>
              <button type="button" className={tab(mode === "place")} onClick={() => setMode("place")}>
                Place / area
              </button>
            </div>

            {mode === "coords" ? (
              <form onSubmit={submitCoords} className="mt-3 flex flex-col gap-2">
                <label htmlFor="zm-coords" className="text-xs font-medium text-neutral-600">
                  One point per line — latitude, longitude. A name before it is kept.
                </label>
                <textarea
                  id="zm-coords"
                  rows={4}
                  className={`${input} font-mono text-[13px]`}
                  placeholder={"23.0225, 72.5714\nVenue B: 21.1702, 72.8311"}
                  value={coordsText}
                  onChange={(e) => setCoordsText(e.target.value)}
                />
                {coordsError && <p className="text-xs text-amber-700">{coordsError}</p>}
                <RadiusPicker value={radius} onChange={setRadius} />
                <button type="submit" className="rounded-md bg-neutral-900 py-2 text-sm font-medium text-white hover:bg-neutral-800">
                  Check zone
                </button>
              </form>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                <label className="text-xs font-medium text-neutral-600">Place, area, city or address in India — suggestions appear as you type</label>
                <PlaceSearch onPick={pickPlace} bias={mapCentre} placeholder="e.g. GMDC Ground, Ahmedabad" />
                <RadiusPicker value={radius} onChange={setRadius} />
              </div>
            )}
            <p className="mt-2 text-[11px] text-neutral-400">Tip: click anywhere on the map to check that spot.</p>
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-neutral-200 bg-white">
            <div className="flex items-center justify-between border-b border-neutral-100 px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Checks ({items.length})</span>
              {items.length > 0 && (
                <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={!!exporting || done.length === 0}
                  onClick={() => void report(done, "all")}
                  title="One PDF with every checked place: map images with zones, coordinates and restricted areas"
                  className="rounded-md bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-neutral-800 disabled:bg-neutral-300"
                >
                  {exporting === "all" ? "Making PDF…" : `PDF report (${done.length})`}
                </button>
                <button
                  type="button"
                  className="text-xs text-neutral-500 hover:text-red-600"
                  onClick={() => {
                    if (window.confirm("Clear every check from this list?")) {
                      setItems([]);
                      setSelected(null);
                    }
                  }}
                >
                  Clear all
                </button>
                </div>
              )}
            </div>
            {exportError && (
              <p className="border-b border-neutral-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                {exportError}{" "}
                <button type="button" className="underline" onClick={() => setExportError("")}>
                  Dismiss
                </button>
              </p>
            )}
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {items.length === 0 && (
                <li className="px-4 py-8 text-center text-sm text-neutral-400">No checks yet. Results appear here.</li>
              )}
              {items.map((item) => (
                <ResultRow
                  key={item.id}
                  item={item}
                  selected={item.id === selected}
                  onShow={() => {
                    setSelected(item.id);
                    focus(item);
                  }}
                  onRecheck={() => recheck(item)}
                  onRemove={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
                  exporting={exporting?.startsWith(item.id) ? (exporting.endsWith("img") ? "img" : "pdf") : exporting ? "other" : null}
                  onScreenshot={() => void screenshot(item)}
                  onPdf={() => void report([item], `${item.id}:pdf`)}
                />
              ))}
            </ul>
          </div>
        </div>

        {/* Map */}
        <div className="relative h-[70vh] overflow-hidden rounded-xl border border-neutral-200 lg:h-[calc(100vh-10rem)]">
          <div ref={mapEl} className="absolute inset-0 z-0 cursor-crosshair" />
          <div className="absolute left-14 top-3 z-[600] w-[min(380px,calc(100%-11rem))]">
            <PlaceSearch onPick={pickPlace} bias={mapCentre} placeholder="Search Zone Map" />
          </div>
          <div className="absolute right-3 top-3 z-[500] flex flex-col items-end gap-2">
            <div className="flex overflow-hidden rounded-md border border-neutral-300 bg-white text-xs font-medium shadow-sm">
              {(["street", "satellite"] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBase(b)}
                  className={`px-3 py-1.5 capitalize ${base === b ? "bg-neutral-900 text-white" : "text-neutral-700 hover:bg-neutral-50"}`}
                >
                  {b}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow-sm">
              <input type="checkbox" checked={showZones} onChange={(e) => setShowZones(e.target.checked)} />
              Show zones
            </label>
          </div>
          <div className="absolute bottom-6 left-3 z-[500] rounded-md border border-neutral-200 bg-white/95 px-3 py-2 text-[11px] text-neutral-700 shadow-sm">
            <div className="mb-1 font-semibold text-neutral-900">DigitalSky zones</div>
            <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-red-500 bg-red-500/40" /> Red — no flying without central govt. permission</div>
            <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-yellow-400 bg-yellow-400/40" /> Yellow — ATC permission needed</div>
            <div className="flex items-center gap-2"><span className="size-3 rounded-sm border border-neutral-300 bg-white" /> Unshaded — green</div>
            <div className="mt-1 text-neutral-400">Shapes show from zoom 5. Always confirm on digitalsky.aai.aero.</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RadiusPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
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

function ResultRow({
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
            {look ? (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${look.badge}`}>{look.label}</span>
            ) : item.status === "checking" ? (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">Checking…</span>
            ) : (
              <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-semibold text-neutral-700">Not checked</span>
            )}
            <span className="text-[11px] text-neutral-400">{radiusText(item.radius)}</span>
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
        </div>
        <button type="button" onClick={onRemove} title="Remove" className="px-1 text-neutral-400 hover:text-red-600">
          ✕
        </button>
      </div>

      {look && <p className="mt-1.5 text-xs text-neutral-600">{look.text}</p>}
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
        {item.status === "done" && (
          <>
            <button
              type="button"
              disabled={!!exporting}
              onClick={onScreenshot}
              title="Download the map image with the zones drawn on it"
              className="font-medium text-neutral-800 hover:text-neutral-950 disabled:text-neutral-300"
            >
              {exporting === "img" ? "Making image…" : "Screenshot"}
            </button>
            <button
              type="button"
              disabled={!!exporting}
              onClick={onPdf}
              title="Download a PDF of this check to print"
              className="font-medium text-neutral-800 hover:text-neutral-950 disabled:text-neutral-300"
            >
              {exporting === "pdf" ? "Making PDF…" : "PDF"}
            </button>
          </>
        )}
      </div>
    </li>
  );
}
