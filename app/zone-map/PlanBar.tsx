"use client";

import Link from "next/link";
import type { ZonePlan } from "@/app/lib/zone-plans";

/* The top of the Zone Map: which event plan is open, its client, date and
 * time, and saving it (to Zone Map plans, not to Shows) or moving it to
 * Shows once the show is confirmed. */

export function PlanBar({
  plans,
  plansError,
  planId,
  client,
  eventDate,
  eventTime,
  status,
  dirty,
  savedAt,
  onOpen,
  onClient,
  onDate,
  onTime,
  onSave,
  onMove,
  onDelete,
  moveBlocked,
}: {
  plans: ZonePlan[] | null;
  plansError: string | null;
  planId: string | null;
  client: string;
  eventDate: string;
  eventTime: string;
  status: "planning" | "moved";
  dirty: boolean;
  savedAt: string;
  onOpen: (id: string | null) => void;
  onClient: (v: string) => void;
  onDate: (v: string) => void;
  onTime: (v: string) => void;
  onSave: () => void;
  onMove: () => void;
  onDelete: () => void;
  /** Why Move to Shows is unavailable, or "" when it can be used. */
  moveBlocked: string;
}) {
  const input = "rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-neutral-900";
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[180px] flex-col text-[11px] font-medium text-neutral-500">
          Event plan
          <select className={input} value={planId ?? ""} onChange={(e) => onOpen(e.target.value || null)}>
            <option value="">{planId ? "+ New plan" : "New plan (not saved)"}</option>
            {(plans ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.client || "No client"}
                {p.eventDate ? ` — ${p.eventDate}` : ""}
                {p.status === "moved" ? " (in Shows)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[200px] flex-1 flex-col text-[11px] font-medium text-neutral-500">
          Client name
          <input className={input} value={client} placeholder="e.g. Adani Group wedding" onChange={(e) => onClient(e.target.value)} />
        </label>
        <label className="flex flex-col text-[11px] font-medium text-neutral-500">
          Event date
          <input type="date" className={input} value={eventDate} onChange={(e) => onDate(e.target.value)} />
        </label>
        <label className="flex flex-col text-[11px] font-medium text-neutral-500">
          Time
          <input type="time" step={3600} className={`${input} w-28`} value={eventTime} onChange={(e) => onTime(e.target.value)} />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSave}
            className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            {planId ? "Save plan" : "Save as plan"}
          </button>
          {status === "moved" ? (
            <Link href="/" className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              In Shows ✓
            </Link>
          ) : (
            <button
              type="button"
              onClick={onMove}
              disabled={!!moveBlocked}
              title={moveBlocked || "Create a show (inquiry) from this plan with the place you have open"}
              className="rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:text-neutral-300"
            >
              Move to Shows
            </button>
          )}
          {planId && (
            <button type="button" onClick={onDelete} title="Delete this plan" className="px-1 text-neutral-400 hover:text-red-600">
              Delete
            </button>
          )}
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-neutral-400">
        {plansError ? (
          <span className="text-red-600">{plansError}</span>
        ) : dirty ? (
          <span className="text-amber-700">Unsaved changes.</span>
        ) : planId ? (
          `Saved${savedAt ? ` · ${new Date(savedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}. Plans stay on the Zone Map until you move them to Shows.`
        ) : (
          "Scouting: add a client and date, then save it as a plan. It is kept here only — not in Shows."
        )}
      </p>
    </div>
  );
}
