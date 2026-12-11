"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getServerSnapshot, getSnapshot, saveShowLayout, subscribe } from "../lib/store";
import { SHOW_STATUSES, formatDate, type ShowLayout } from "../lib/types";
import { useAuth } from "../components/AuthProvider";

type LayoutFields = Omit<ShowLayout, "imageUrl" | "savedAt">;

/** The last layout saved without a show, kept in this browser. */
const LOCAL_KEY = "flybit_maps_saved_layout";

function readLocal(): ShowLayout | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as ShowLayout) : null;
  } catch {
    return null;
  }
}

function writeLocal(layout: ShowLayout) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(layout));
  } catch {
    /* storage full or blocked: the show copy still saves */
  }
}

const stamp = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

/** The show the planner was opened for, from "Plan layout" on a show. */
function linkedShowId(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("show") ?? "";
}

/** The bar over the map that ties the planner to a show: it names the show
 *  being planned, puts that show's saved layout back when Maps opens from it,
 *  and saves the layout on the map (snapshot and numbers) onto the show, so
 *  the show's report PDF can print it. */
export function ShowLink({
  capture,
  onRestore,
  onGoTo,
}: {
  /** The layout as it stands on the map, with a snapshot of it. */
  capture: () => Promise<{ imageDataUrl: string; layout: LayoutFields }>;
  /** Put a saved layout back on the map. */
  onRestore: (layout: ShowLayout) => void;
  /** Move the map to "lat, lng" — for a show with no layout yet. */
  onGoTo: (coordinates: string) => void;
}) {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const { can } = useAuth();
  const [showId, setShowId] = useState(linkedShowId);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const opened = useRef(false);
  const [localSaved, setLocalSaved] = useState<string | null>(null);

  /* Opened on its own (not from a show): bring back the last layout saved here. */
  useEffect(() => {
    if (linkedShowId()) return;
    const saved = readLocal();
    if (!saved) return;
    const t = setTimeout(() => {
      onRestore(saved);
      setLocalSaved(saved.savedAt);
    }, 300); // let the map finish mounting first
    return () => clearTimeout(t);
    // Once, when Maps opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Shows still in play first — they are the ones being planned. */
  const shows = useMemo(() => {
    const all = state?.shows ?? [];
    const open = all.filter((s) => s.showStatus === "inquiry" || s.showStatus === "confirmed");
    return [...open, ...all.filter((s) => !open.includes(s))];
  }, [state]);
  const show = shows.find((s) => s.id === showId);

  /* Opened from a show: once its data is in, start from its saved layout, or
     from its takeoff point if nothing is saved yet. Only for that first show —
     picking another one below must not wipe what is on the map. */
  useEffect(() => {
    if (opened.current || !show || show.id !== linkedShowId()) return;
    opened.current = true;
    // Not cancelled on re-render: the planner hands over new callbacks every
    // render, and this has to happen exactly once.
    setTimeout(() => {
      if (show.layout) onRestore(show.layout);
      else if (show.coordinates.trim()) onGoTo(show.coordinates.trim());
    }, 300); // let the map finish mounting first
  }, [show, onRestore, onGoTo]);

  /** Saves everything on the map: the grid, barricade, pilot station, text,
   *  arrows and measurement. Always into this browser, so Maps reopens with
   *  it; and onto the chosen show, with a snapshot for its report PDF. */
  async function save() {
    if (saving) return;
    if (show?.layout && !window.confirm(`Replace the layout already saved on ${show.client || "this show"}?`)) return;
    setSaving(true);
    setNote(null);
    try {
      const { imageDataUrl, layout } = await capture();
      const savedAt = new Date().toISOString();
      writeLocal({ ...layout, imageUrl: "", savedAt });
      setLocalSaved(savedAt);
      if (!show) {
        setNote({ ok: true, text: "Saved. Maps will open with this layout next time." });
        return;
      }
      let imageUrl = "";
      try {
        const blob = await (await fetch(imageDataUrl)).blob();
        const form = new FormData();
        form.append("file", new File([blob], `layout-${show.id}.png`, { type: "image/png" }));
        form.append("folder", "CRM/show-layouts");
        const res = await fetch("/api/upload", { method: "POST", body: form });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (res.ok && data.url) imageUrl = data.url;
      } catch {
        /* the layout still saves without its picture */
      }
      saveShowLayout(show.id, { ...layout, imageUrl: imageUrl || show.layout?.imageUrl || "", savedAt });
      setNote(
        imageUrl
          ? { ok: true, text: "Saved to the show — it will print in the show's report PDF." }
          : { ok: false, text: "Layout saved to the show, but the map picture couldn't be uploaded. Try saving again." },
      );
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : "Could not save the layout." });
    } finally {
      setSaving(false);
    }
  }

  const canSave = !show || can("shows", "edit");

  return (
    <div
      style={{
        position: "absolute",
        top: 76,
        left: 20,
        zIndex: 1200,
        display: "flex",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
        maxWidth: "calc(100% - 40px)",
        padding: "8px 10px",
        background: "rgba(255, 255, 255, 0.97)",
        border: "1px solid var(--border-subtle)",
        borderRadius: 10,
        boxShadow: "var(--shadow-md)",
        fontSize: 13,
      }}
    >
      <span style={{ fontWeight: 600, color: "var(--text-main)" }}>Show</span>
      <select
        aria-label="Show this layout is for"
        value={showId}
        onChange={(e) => {
          setShowId(e.target.value);
          setNote(null);
        }}
        style={{
          padding: "6px 8px",
          borderRadius: 8,
          border: "1px solid var(--border-subtle)",
          fontSize: 13,
          maxWidth: 300,
          background: "#fff",
        }}
      >
        <option value="">Not linked to a show</option>
        {shows.map((s) => (
          <option key={s.id} value={s.id}>
            {[s.client || "No client", s.location, s.showDate ? formatDate(s.showDate) : "", SHOW_STATUSES[s.showStatus]]
              .filter(Boolean)
              .join(" · ")}
          </option>
        ))}
      </select>
      {canSave && (
        <button
          type="button"
          className="btn-primary"
          onClick={() => void save()}
          disabled={saving}
          style={{ padding: "7px 14px", width: "auto", fontSize: 13 }}
          title={
            show
              ? "Save everything on the map (grid, barricade, text, arrows) onto this show"
              : "Save everything on the map (grid, barricade, text, arrows); Maps opens with it next time"
          }
        >
          {saving ? "Saving…" : show ? "Save layout to show" : "Save layout"}
        </button>
      )}
      {note ? (
        <span style={{ fontSize: 12, color: note.ok ? "#059669" : "#e11d48" }}>{note.text}</span>
      ) : show?.layout ? (
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          Saved: {show.layout.rows} × {show.layout.cols}, {show.layout.drones} drones · {stamp.format(new Date(show.layout.savedAt))}
        </span>
      ) : show ? (
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>No layout saved on this show yet</span>
      ) : localSaved ? (
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Last saved {stamp.format(new Date(localSaved))}</span>
      ) : null}
    </div>
  );
}
