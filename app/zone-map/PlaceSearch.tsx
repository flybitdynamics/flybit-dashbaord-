"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { parseLine } from "./zones";

/* A search box that suggests places while you type, like Google Maps:
 * ↑/↓ to move, Enter to pick, Esc to close. Empty and focused, it lists your
 * recent searches. Coordinates typed in are offered as they are. */

export type Place = {
  name: string;
  detail: string;
  kind?: string;
  lat: number;
  lon: number;
  placeId?: string;
  /** south, north, west, east */
  bbox?: [number, number, number, number];
};

const RECENT = "flybit_zone_recent";
const WAIT = 220;

function loadRecent(): Place[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? "[]") as Place[];
    return Array.isArray(list) ? list.slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function PlaceSearch({
  onPick,
  bias,
  placeholder = "Search a place, area or address",
  className = "",
  autoFocus = false,
}: {
  onPick: (place: Place) => void;
  /** Where the map is looking, so nearby places come first. */
  bias?: () => { lat: number; lon: number } | null;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<Place[]>(loadRecent);
  const [picking, setPicking] = useState(false);

  const listId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Google bills a run of typing plus the pick as one session. */
  const session = useRef("");

  const typed = text.trim();
  const coords = parseLine(typed);
  const coordOption: Place | null = coords
    ? { name: coords.label || `${coords.lat.toFixed(6)}, ${coords.lon.toFixed(6)}`, detail: "Coordinates", kind: "Point", lat: coords.lat, lon: coords.lon }
    : null;
  const showRecent = typed.length < 2;
  const options: Place[] = showRecent ? recent : [...(coordOption ? [coordOption] : []), ...results];

  function search(q: string) {
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    const b = bias?.();
    session.current ||= crypto.randomUUID();
    const params = new URLSearchParams({ q, session: session.current });
    if (b) {
      params.set("lat", b.lat.toFixed(4));
      params.set("lon", b.lon.toFixed(4));
    }
    setLoading(true);
    fetch(`/api/geocode?${params}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j: { places?: Place[]; error?: string }) => {
        if (ctrl.signal.aborted) return;
        setResults(j.places ?? []);
        setError(j.error ?? "");
        setActive(0);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Place search failed. Check the connection and try again.");
        setLoading(false);
      });
  }

  function change(value: string) {
    setText(value);
    setOpen(true);
    setActive(0);
    if (timer.current) clearTimeout(timer.current);
    const q = value.trim();
    if (q.length < 2 || parseLine(q)) {
      request.current?.abort();
      setResults([]);
      setLoading(false);
      setError("");
      return;
    }
    timer.current = setTimeout(() => search(q), WAIT);
  }

  /** Google's suggestions carry no location until one is picked. */
  async function pick(choice: Place) {
    let p = choice;
    if (p.placeId && !Number.isFinite(p.lat)) {
      setPicking(true);
      setError("");
      try {
        const res = await fetch(`/api/geocode?placeId=${encodeURIComponent(p.placeId)}&session=${encodeURIComponent(session.current)}`);
        const j = (await res.json()) as { place?: Pick<Place, "lat" | "lon" | "bbox">; error?: string };
        if (!res.ok || !j.place) throw new Error(j.error ?? "Could not find where this place is.");
        p = { ...p, ...j.place };
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not find where this place is.");
        setOpen(true);
        return;
      } finally {
        setPicking(false);
        session.current = "";
      }
    }
    const next = [p, ...recent.filter((r) => !(r.name === p.name && r.lat === p.lat && r.lon === p.lon))].slice(0, 8);
    setRecent(next);
    try {
      localStorage.setItem(RECENT, JSON.stringify(next));
    } catch {
      /* private window */
    }
    setText(p.detail === "Coordinates" ? "" : p.name);
    setOpen(false);
    inputRef.current?.blur();
    onPick(p);
  }

  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(options.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (options[active]) void pick(options[active]);
      else if (typed.length >= 2) {
        if (timer.current) clearTimeout(timer.current);
        search(typed);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const showList = open && (options.length > 0 || loading || error || (!showRecent && !loading));

  return (
    <div className={`relative ${className}`}>
      <div className="flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 shadow-sm focus-within:border-neutral-900">
        <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="m13 13 4 4" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => change(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={key}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
          role="combobox"
          aria-expanded={!!showList}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
        />
        {(loading || picking) && <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" />}
        {text && !loading && !picking && (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => change("")}
            className="shrink-0 text-neutral-400 hover:text-neutral-800"
          >
            ✕
          </button>
        )}
      </div>

      {showList && (
        <div className="absolute left-0 right-0 top-full z-[1000] mt-1 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-lg">
          {showRecent && recent.length > 0 && (
            <div className="flex items-center justify-between px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              <span>Recent searches</span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setRecent([]);
                  try {
                    localStorage.removeItem(RECENT);
                  } catch {
                    /* ignore */
                  }
                }}
                className="font-normal normal-case tracking-normal hover:text-neutral-800"
              >
                Clear
              </button>
            </div>
          )}
          {showRecent && recent.length === 0 && (
            <p className="px-3 py-3 text-xs text-neutral-500">Start typing a place — suggestions appear as you type.</p>
          )}
          <ul id={listId} role="listbox" className="max-h-80 overflow-y-auto py-1">
            {options.map((p, i) => (
              <li key={`${p.name}|${p.lat}|${p.lon}|${i}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => void pick(p)}
                  className={`flex w-full items-start gap-2.5 px-3 py-2 text-left ${i === active ? "bg-neutral-100" : ""}`}
                >
                  <span className="mt-0.5 text-neutral-400">
                    {showRecent ? (
                      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7">
                        <circle cx="10" cy="10" r="7" />
                        <path d="M10 6v4l2.5 2" strokeLinecap="round" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7">
                        <path d="M10 17.5s5.5-5.2 5.5-9.3a5.5 5.5 0 0 0-11 0c0 4.1 5.5 9.3 5.5 9.3Z" />
                        <circle cx="10" cy="8.2" r="2" />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-neutral-900">
                      <Highlight text={p.name} query={showRecent ? "" : typed} />
                    </span>
                    {p.detail && <span className="block truncate text-xs text-neutral-500">{p.detail}</span>}
                  </span>
                  {p.kind && (
                    <span className="mt-0.5 shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-500">{p.kind}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {!showRecent && !loading && !error && options.length === 0 && (
            <p className="px-3 pb-3 text-xs text-neutral-500">No places found for “{typed}”. Try another spelling, a landmark or the city name.</p>
          )}
          {error && <p className="px-3 pb-3 text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** The typed words in bold, as Google does. */
function Highlight({ text, query }: { text: string; query: string }) {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 0);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((part, i) =>
        words.includes(part.toLowerCase()) ? (
          <b key={i} className="font-semibold">
            {part}
          </b>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}
