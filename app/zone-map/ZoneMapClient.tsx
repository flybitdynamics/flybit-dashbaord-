"use client";

import dynamic from "next/dynamic";

/* Leaflet reaches for `window` as soon as it is imported, so the map only
   ever loads in the browser. */
export const ZoneMapClient = dynamic(() => import("./ZoneMapView").then((m) => m.ZoneMapView), {
  ssr: false,
  loading: () => <div className="flex h-[70vh] items-center justify-center text-sm text-neutral-500">Loading map…</div>,
});
