"use client";

import { useState } from "react";

/* "Check nearby green zone": finds open green-zone ground around the current
 * place, within a range, with room for the drones, through
 * /api/zone-check/nearby. Each spot can be shown on the map or checked and
 * added to the plan. */

export type GreenSpot = {
  lat: number;
  lon: number;
  distanceKm: number;
  direction: string;
  openRadiusM: number;
  verified: boolean;
  note?: string;
  land?: string;
  place?: string;
  around?: string[];
};

export type GreenVenue = {
  id: string;
  name: string;
  kind: string;
  address: string;
  lat: number;
  lon: number;
  distanceKm: number;
  direction: string;
  openRadiusM: number;
  verified: boolean;
};

export type NearbyFound = {
  siteId: string;
  clearance: number;
  rangeKm: number;
  centreGreen: boolean;
  greenShare: number;
  spots: GreenSpot[];
  venues: GreenVenue[];
  venuesChecked: number;
};

const RANGES = [1, 2, 5, 10, 20];
const ROOM = [
  { value: 100, label: "100 m (small show)" },
  { value: 200, label: "200 m (standard)" },
  { value: 300, label: "300 m" },
  { value: 500, label: "500 m (large show)" },
];

export function NearbyCard({
  site,
  found,
  onFound,
  onShow,
  onUse,
  onUseVenue,
}: {
  site: { id: string; lat: number; lon: number; label: string } | null;
  found: NearbyFound | null;
  onFound: (f: NearbyFound | null) => void;
  onShow: (s: GreenSpot) => void;
  onUse: (s: GreenSpot, index: number, clearance: number) => void;
  onUseVenue: (v: GreenVenue, clearance: number) => void;
}) {
  const [rangeKm, setRangeKm] = useState(5);
  const [clearance, setClearance] = useState(200);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const mine = found && site && found.siteId === site.id ? found : null;

  async function search() {
    if (!site) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/zone-check/nearby", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: site.lat, lon: site.lon, rangeKm, clearance }),
      });
      const j = (await res.json()) as Omit<NearbyFound, "siteId" | "clearance" | "rangeKm"> & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "The search failed.");
      onFound({ ...j, siteId: site.id, clearance, rangeKm });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The search failed.");
    } finally {
      setBusy(false);
    }
  }

  const select = "w-full rounded-md border border-neutral-300 px-2 py-1.5 text-sm";

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Check nearby green zone</div>
      <p className="mt-1 text-[11px] text-neutral-500">Open ground with no red or yellow zone, where the drones can fly.</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-[11px] text-neutral-600">
          Within
          <select className={select} value={rangeKm} onChange={(e) => setRangeKm(Number(e.target.value))}>
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {r} km
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] text-neutral-600">
          Room for drones
          <select className={select} value={clearance} onChange={(e) => setClearance(Number(e.target.value))}>
            {ROOM.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        type="button"
        disabled={!site || busy}
        onClick={() => void search()}
        className="mt-2 w-full rounded-md bg-emerald-600 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:bg-neutral-300"
      >
        {busy ? "Searching green zones…" : site ? "Find green zones nearby" : "Check a place first"}
      </button>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      {mine && (
        <div className="mt-3">
          <p className="text-[11px] text-neutral-600">
            {mine.centreGreen ? "The place itself has room in a green zone. " : ""}
            About {mine.greenShare}% of the area within {mine.rangeKm} km is green.
          </p>
          {mine.spots.length === 0 && mine.venues.length === 0 && (
            <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
              No green spot with {mine.clearance} m of room within {mine.rangeKm} km. Try a wider range or less room.
            </p>
          )}
          {mine.venues.length > 0 && (
            <>
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                Venues in green zone ({mine.venues.length})
              </div>
              <ul className="mt-1.5 space-y-1.5">
                {mine.venues.map((v, i) => (
                  <li key={v.id} className="rounded-lg border border-emerald-200 bg-white px-2.5 py-2">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded bg-emerald-700 text-[10px] font-bold text-white">V{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold leading-tight text-neutral-900">{v.name}</div>
                        <div className="text-[11px] text-neutral-600">
                          {v.kind || "Venue"} · {v.distanceKm} km {v.direction} · ~{v.openRadiusM >= 1000 ? `${(v.openRadiusM / 1000).toFixed(1)} km` : `${v.openRadiusM} m`} to the nearest zone
                        </div>
                        {v.address && <div className="truncate text-[11px] text-neutral-400">{v.address}</div>}
                      </div>
                      {v.verified && <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">GREEN ✓</span>}
                    </div>
                    <div className="mt-1 flex gap-3 pl-7 text-[11px]">
                      <button type="button" onClick={() => onShow({ ...v, openRadiusM: v.openRadiusM, verified: v.verified })} className="text-neutral-700 hover:text-neutral-950">
                        Show on map
                      </button>
                      <button type="button" onClick={() => onUseVenue(v, mine.clearance)} className="font-semibold text-emerald-700 hover:text-emerald-900">
                        Check &amp; add to plan
                      </button>
                      <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.name)}&query_place_id=${v.id}`} target="_blank" rel="noreferrer" className="text-neutral-700 hover:text-neutral-950">
                        Google Maps ↗
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Open green ground</div>
            </>
          )}
          <ol className="mt-2 space-y-1.5">
            {mine.spots.map((s, i) => (
              <li key={`${s.lat},${s.lon}`} className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">{i + 1}</span>
                  <span className="text-sm font-semibold text-neutral-900">
                    {s.distanceKm} km {s.direction}
                  </span>
                  {s.verified ? (
                    <span className="ml-auto rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">GREEN ✓</span>
                  ) : (
                    <span className="ml-auto rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-700">Unconfirmed</span>
                  )}
                </div>
                <div className="mt-0.5 pl-7 text-[11px] text-neutral-600">
                  ~{s.openRadiusM >= 1000 ? `${(s.openRadiusM / 1000).toFixed(1)} km` : `${s.openRadiusM} m`} to the nearest zone ·{" "}
                  <span className="font-mono">
                    {s.lat.toFixed(5)}, {s.lon.toFixed(5)}
                  </span>
                </div>
                {(s.land || s.place) && (
                  <div className="pl-7 text-[11px] font-medium text-neutral-800">
                    {[s.land, s.place].filter(Boolean).join(" — ")}
                  </div>
                )}
                {s.around && s.around.length > 0 && <div className="pl-7 text-[11px] text-emerald-800">Nearby: {s.around.join(", ")}</div>}
                {s.note && <div className="pl-7 text-[11px] text-amber-700">{s.note}</div>}
                <div className="mt-1 flex gap-3 pl-7 text-[11px]">
                  <button type="button" onClick={() => onShow(s)} className="text-neutral-700 hover:text-neutral-950">
                    Show on map
                  </button>
                  <button type="button" onClick={() => onUse(s, i, mine.clearance)} className="font-semibold text-emerald-700 hover:text-emerald-900">
                    Check &amp; add to plan
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${s.lat},${s.lon}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-neutral-700 hover:text-neutral-950"
                  >
                    Google Maps ↗
                  </a>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[10px] text-neutral-400">
            Zones from DigitalSky, confirmed with its lookup; venues from Google Maps ({mine.venuesChecked} looked at); ground type from OpenStreetMap. Check the ground itself (open field, no wires or crowds) before booking.
          </p>
        </div>
      )}
    </div>
  );
}
