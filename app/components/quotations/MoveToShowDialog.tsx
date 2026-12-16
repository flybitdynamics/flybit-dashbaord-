"use client";

import { useState } from "react";
import { Show, formatMoney } from "../../lib/types";

/** Checks the show that a confirmed quotation becomes, before it is made.
 *  Everything comes from the quotation except the date and times. */
export function MoveToShowDialog({
  number,
  initial,
  onCreate,
  onCancel,
}: {
  number: string;
  initial: Omit<Show, "id">;
  onCreate: (show: Omit<Show, "id">) => void;
  onCancel: () => void;
}) {
  const [show, setShow] = useState(initial);
  const set = (patch: Partial<Omit<Show, "id">>) => setShow((s) => ({ ...s, ...patch }));
  const field = "w-full rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-neutral-900";
  const label = "flex flex-col gap-1 text-xs font-medium text-neutral-600";

  return (
    <div className="inv-noprint fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Move to Shows">
      <form
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(show);
        }}
      >
        <div className="border-b border-neutral-100 px-5 py-4">
          <h3 className="text-base font-semibold text-neutral-900">Move {number || "quotation"} to Shows</h3>
          <p className="mt-0.5 text-xs text-neutral-500">
            Filled in from the quotation — check it, add the date and time, then create the show. The quotation is marked Accepted and linked to it.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 overflow-y-auto px-5 py-4">
          <label className={`${label} col-span-2`}>
            Client
            <input required className={field} value={show.client} onChange={(e) => set({ client: e.target.value })} />
          </label>
          <label className={label}>
            Show date
            <input required type="date" className={field} value={show.showDate} onChange={(e) => set({ showDate: e.target.value })} />
          </label>
          <label className={label}>
            Stage
            <select className={field} value={show.showStatus} onChange={(e) => set({ showStatus: e.target.value as Show["showStatus"] })}>
              <option value="confirmed">Confirmed</option>
              <option value="inquiry">Inquiry</option>
            </select>
          </label>
          <label className={label}>
            Start time
            <input type="time" className={field} value={show.showStartTime} onChange={(e) => set({ showStartTime: e.target.value })} />
          </label>
          <label className={label}>
            End time
            <input type="time" className={field} value={show.showEndTime} onChange={(e) => set({ showEndTime: e.target.value })} />
          </label>
          <label className={label}>
            Venue / area
            <input className={field} value={show.area} placeholder="e.g. Empire Party Plot" onChange={(e) => set({ area: e.target.value })} />
          </label>
          <label className={label}>
            City
            <input className={field} value={show.location} onChange={(e) => set({ location: e.target.value })} />
          </label>
          <label className={`${label} col-span-2`}>
            Venue address
            <input className={field} value={show.venueAddress} onChange={(e) => set({ venueAddress: e.target.value })} />
          </label>
          <label className={label}>
            Drones
            <input type="number" min={0} className={field} value={show.droneCount || ""} onChange={(e) => set({ droneCount: Number(e.target.value) || 0 })} />
          </label>
          <label className={label}>
            Show amount (₹, before GST)
            <input type="number" min={0} className={field} value={show.showAmount || ""} onChange={(e) => set({ showAmount: Number(e.target.value) || 0 })} />
          </label>
          <label className={`${label} col-span-2`}>
            Notes
            <textarea rows={4} className={`${field} text-xs`} value={show.notes} onChange={(e) => set({ notes: e.target.value })} />
          </label>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-neutral-100 px-5 py-3">
          <span className="text-xs text-neutral-500">{show.showAmount ? formatMoney(show.showAmount) : "No amount"}</span>
          <div className="flex gap-2">
            <button type="button" onClick={onCancel} className="rounded-md bg-neutral-100 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-200">
              Cancel
            </button>
            <button type="submit" className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-800">
              Create show
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
