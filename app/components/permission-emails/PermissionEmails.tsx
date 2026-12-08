"use client";

import { useMemo, useState } from "react";
import {
  CENTRAL_CONTACTS,
  CENTRAL_MISSING,
  MOCA_RED_ZONE,
  PERMISSION_EMAILS_CHECKED,
  PermissionContact,
  PermissionRegion,
  searchRegions,
} from "../../lib/permission-emails";
import { SiteHeader } from "../SiteHeader";

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  function copy(text: string) {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(text);
      window.setTimeout(() => setCopied((c) => (c === text ? null : c)), 1400);
    });
  }
  return { copied, copy };
}

function EmailLine({
  contact,
  highlight,
  copied,
  onCopy,
}: {
  contact: PermissionContact;
  highlight: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <li className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md px-2 py-1.5 ${highlight ? "bg-amber-50" : ""}`}>
      <span className="min-w-28 text-xs font-medium text-neutral-500">{contact.place}</span>
      <a href={`mailto:${contact.email}`} className="break-all font-mono text-[13px] text-neutral-900 underline-offset-2 hover:underline">
        {contact.email}
      </a>
      <button
        type="button"
        onClick={onCopy}
        className="rounded px-1.5 py-0.5 text-[11px] text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
      >
        {copied ? "Copied" : "Copy"}
      </button>
      {contact.note && <span className="w-full pl-0 text-[11px] text-neutral-400 sm:w-auto">{contact.note}</span>}
    </li>
  );
}

function ZoneList({
  title,
  dot,
  contacts,
  matchedPlace,
  copied,
  onCopy,
}: {
  title: string;
  dot: string;
  contacts: PermissionContact[];
  matchedPlace: string | null;
  copied: string | null;
  onCopy: (email: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-600">
        <span className={`size-2 rounded-full ${dot}`} />
        {title}
      </h3>
      {contacts.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-neutral-400">
          No verified email found. Get it from the office&apos;s own website or by phone.
        </p>
      ) : (
        <ul className="flex flex-col">
          {contacts.map((c) => (
            <EmailLine
              key={`${c.place}-${c.email}`}
              contact={c}
              highlight={c.place === matchedPlace}
              copied={copied === c.email}
              onCopy={() => onCopy(c.email)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function RegionCard({
  region,
  matchedPlace,
  copied,
  onCopy,
}: {
  region: PermissionRegion;
  matchedPlace: string | null;
  copied: string | null;
  onCopy: (text: string) => void;
}) {
  const all = [MOCA_RED_ZONE, ...region.red, ...region.yellow].map((c) => c.email);
  const allText = all.join(", ");
  return (
    <section className="card flex flex-col gap-3 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold text-neutral-900">{region.name}</h2>
          <span className="text-[11px] uppercase tracking-wider text-neutral-400">{region.kind === "ut" ? "Union territory" : "State"}</span>
        </div>
        <div className="flex gap-1">
          <a
            href={`mailto:${all.join(",")}`}
            className="rounded-md bg-neutral-100 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-200"
          >
            Email all
          </a>
          <button
            type="button"
            onClick={() => onCopy(allText)}
            className="rounded-md bg-neutral-100 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-200"
          >
            {copied === allText ? "Copied" : "Copy all"}
          </button>
        </div>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <ZoneList
          title="Red Zone · MoCA, Home Dept & Police"
          dot="bg-red-500"
          contacts={[MOCA_RED_ZONE, ...region.red]}
          matchedPlace={matchedPlace}
          copied={copied}
          onCopy={onCopy}
        />
        <ZoneList
          title="Yellow Zone · Airports & ATC"
          dot="bg-amber-400"
          contacts={region.yellow}
          matchedPlace={matchedPlace}
          copied={copied}
          onCopy={onCopy}
        />
      </div>
    </section>
  );
}

/** Type a state, city or airport and get the addresses to send the
 *  permission request to. */
export function PermissionEmails() {
  const [query, setQuery] = useState("");
  const { copied, copy } = useCopy();
  const results = useMemo(() => searchRegions(query), [query]);
  const searching = query.trim().length > 0;

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
      <SiteHeader
        title="Permission Emails"
        subtitle={`Where to email for drone show permission, by state. Official addresses checked ${PERMISSION_EMAILS_CHECKED}.`}
      />

      <div className="relative">
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400"
        >
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5 14 14" />
        </svg>
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type a state, city or airport: Gujarat, Surat, Goa, Lucknow…"
          aria-label="Search states, cities and airports"
          className="w-full rounded-lg bg-white py-3 pl-10 pr-3 text-base shadow-sm outline-none ring-1 ring-neutral-200 placeholder:text-neutral-400 focus-visible:ring-2 focus-visible:ring-neutral-900"
        />
      </div>

      <p className="text-xs text-neutral-500">
        Red Zone applications always go to MoCA&apos;s SDIT Division ({MOCA_RED_ZONE.email}), plus the state&apos;s Home
        Department and Police. Yellow Zone permission comes from the airport&apos;s ATC. &ldquo;Operator&rdquo; addresses reach
        the private airport company, not ATC.
      </p>

      {searching && results.length === 0 && (
        <div className="card px-6 py-10 text-center text-sm text-neutral-500">
          Nothing matches &ldquo;{query}&rdquo;. Try the state&apos;s name.
        </div>
      )}

      <div className="flex flex-col gap-3">
        {results.map(({ region, matchedPlace }) => (
          <RegionCard key={region.name} region={region} matchedPlace={matchedPlace} copied={copied} onCopy={copy} />
        ))}
      </div>

      {!searching && (
        <section className="card flex flex-col gap-3 p-4">
          <h2 className="text-base font-semibold text-neutral-900">Central government</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {CENTRAL_CONTACTS.map((office) => (
              <div key={office.office} className="flex flex-col gap-1">
                <h3 className="text-sm font-medium text-neutral-900">{office.office}</h3>
                <p className="text-xs text-neutral-500">{office.role}</p>
                <ul className="flex flex-col">
                  {office.emails.map((c) => (
                    <EmailLine key={c.email} contact={c} highlight={false} copied={copied === c.email} onCopy={() => copy(c.email)} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-xs text-neutral-400">No verified email found: {CENTRAL_MISSING.join("; ")}.</p>
        </section>
      )}
    </div>
  );
}
