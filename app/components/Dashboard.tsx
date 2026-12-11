"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  CLIENT_TYPES,
  PAYMENT_MODES,
  PAYMENT_STATE_LABELS,
  PERMISSION_STATUSES,
  Payment,
  SHOW_STATUSES,
  Show,
  ZONES,
  byLastChanged,
  formatDate,
  isBooked,
  isOpen,
  isOverdue,
  latestLogTimes,
  paymentStateOf,
  pendingFor,
  receivedFor,
} from "../lib/types";
import {
  addPayment,
  getServerSnapshot,
  getSnapshot,
  removeExpense,
  removePayment,
  removeShow,
  setDronesAvailable,
  setShowStatus,
  subscribe,
  upsertClient,
  upsertExpense,
  upsertShow,
} from "../lib/store";
import {
  getServerSnapshot as teamServerSnapshot,
  getSnapshot as teamSnapshot,
  subscribe as teamSubscribe,
} from "../lib/team-store";
import { ImportShowsDialog } from "./ImportShowsDialog";
import { useAuth } from "./AuthProvider";
import { DocumentsDialog } from "./DocumentsDialog";
import { DronesAvailableBox } from "./DronesAvailableBox";
import { FilterState, Filters, defaultFilters } from "./Filters";
import { ExpenseDialog } from "./finance/ExpenseDialog";
import { PaymentsDialog } from "./PaymentsDialog";
import { PipelineStrip } from "./PipelineStrip";
import { ShowDetailDialog } from "./ShowDetailDialog";
import { ShowDialog } from "./ShowDialog";
import { ShowTable } from "./ShowTable";
import { SiteHeader } from "./SiteHeader";

type Dialog =
  | { kind: "none" }
  | { kind: "detail"; show: Show }
  | { kind: "show"; show: Show | null }
  | { kind: "payments"; show: Show }
  | { kind: "expense"; show: Show; backToDetail: boolean }
  | { kind: "documents"; show: Show }
  | { kind: "import" };

export function Dashboard() {
  const { can } = useAuth();
  const canCreate = can("shows", "create");
  const canEditShow = can("shows", "edit");
  const canDeleteShow = can("shows", "delete");
  const canDocuments = can("documents", "view");
  const canExpense = can("finance", "create");
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [dialog, setDialog] = useState<Dialog>({ kind: "none" });

  /* The desk is read from Firestore, so it stays null through the server
     render and arrives on the client without an effect. */
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const team = useSyncExternalStore(teamSubscribe, teamSnapshot, teamServerSnapshot);
  const ready = state !== null;
  const shows = useMemo(() => state?.shows ?? [], [state]);
  const payments = useMemo(() => state?.payments ?? [], [state]);
  const expenses = useMemo(() => state?.expenses ?? [], [state]);
  const clients = useMemo(() => state?.clients ?? [], [state]);
  const pilots = useMemo(() => state?.pilots ?? [], [state]);
  const members = useMemo(() => team?.members ?? [], [team]);
  const places = useMemo(() => state?.places ?? [], [state]);
  const loggedAt = useMemo(() => latestLogTimes(state?.logs ?? []), [state]);
  const settings = state?.settings;
  const storeError = state?.error ?? null;
  const dronesAvailable = settings?.dronesAvailable ?? 0;
  /** Needs more drones than the fleet has. */
  const lacksDrones = (show: Show) => dronesAvailable > 0 && (show.droneCount || 0) > dronesAvailable;
  const shortCount = shows.filter((s) => isOpen(s) && lacksDrones(s)).length;

  /** The live copy, so a stage change shows up in an open dialog at once. */
  const live = (show: Show) => shows.find((s) => s.id === show.id) ?? show;

  function handleDelete(show: Show) {
    if (!window.confirm(`Delete the ${show.client || show.location || "untitled"} show and its payments?`)) {
      return;
    }
    removeShow(show.id);
    setDialog({ kind: "none" });
  }

  const pilotNames = useMemo(
    () => new Map(pilots.map((p) => [p.id, p.name])),
    [pilots],
  );

  const visible = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    const matching = shows.filter((show) => {
      if (filters.zone !== "all" && show.zone !== filters.zone) return false;
      if (filters.drones === "short" && !lacksDrones(show)) return false;

      if (filters.status === "open") {
        if (!isOpen(show)) return false;
      } else if (filters.status !== "all" && show.showStatus !== filters.status) {
        return false;
      }

      if (filters.payment !== "all") {
        if (!isBooked(show)) return false;
        if (filters.payment === "due") {
          if (pendingFor(show, payments) <= 0) return false;
        } else if (filters.payment === "overdue") {
          if (!isOverdue(show, payments)) return false;
        } else if (paymentStateOf(show, payments) !== filters.payment) {
          return false;
        }
      }

      if (filters.pilotId && filters.pilotId !== "all") {
        if (filters.pilotId.startsWith("person-")) {
          const personName = filters.pilotId.replace("person-", "").trim().toLowerCase();
          if ((show.person || "").trim().toLowerCase() !== personName) return false;
        } else {
          if (!show.pilotIds.includes(filters.pilotId)) {
            const pilotName = (pilotNames.get(filters.pilotId) || "").trim().toLowerCase();
            if (!pilotName || (show.person || "").trim().toLowerCase() !== pilotName) {
              return false;
            }
          }
        }
      }

      if (query) {
        const haystack = [
          show.client,
          show.contactName,
          show.contactPhone,
          show.contact,
          show.state,
          show.location,
          show.area,
          show.venueAddress,
          show.notes,
          show.person,
          ...show.pilotIds.map((id) => pilotNames.get(id) ?? ""),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
    // The store keeps shows in show-date order already.
    return filters.sort === "updated" ? byLastChanged(matching, loggedAt) : matching;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lacksDrones reads dronesAvailable
  }, [shows, payments, filters, pilotNames, loggedAt, dronesAvailable]);

  function exportCsv() {
    const headers = [
      "Sr No", "Stage", "Client", "Client type", "Contact person", "Contact number",
      "State", "District / city", "Area", "Zone", "Drone count", "Pilots",
      "Booking date", "Show date", "Show time", "Show amount", "Amount received",
      "Amount pending", "Payment status", "Commission", "Permission",
      "Venue address", "Coordinates", "Notes",
    ];
    const quote = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [headers.map(quote).join(",")];

    visible.forEach((show, index) => {
      const client = clients.find((c) => c.id === show.clientId);
      const booked = isBooked(show);
      lines.push(
        [
          index + 1,
          SHOW_STATUSES[show.showStatus],
          show.client,
          client ? CLIENT_TYPES[client.type] : "",
          show.contactName,
          show.contactPhone || show.contact,
          show.state,
          show.location,
          show.area,
          ZONES[show.zone].label,
          show.droneCount,
          show.pilotIds.map((id) => pilotNames.get(id) ?? "").filter(Boolean).join("; ") || show.person,
          formatDate(show.bookingDate),
          formatDate(show.showDate),
          `${show.showStartTime}–${show.showEndTime}`,
          show.showAmount,
          booked ? receivedFor(show.id, payments) : "",
          booked ? pendingFor(show, payments) : "",
          booked ? PAYMENT_STATE_LABELS[paymentStateOf(show, payments)] : "Not booked",
          show.commission,
          PERMISSION_STATUSES[show.permission],
          show.venueAddress,
          show.coordinates,
          show.notes,
        ]
          .map(quote)
          .join(","),
      );
    });

    lines.push("");
    lines.push(["Payment log"].map(quote).join(","));
    lines.push(
      ["Client", "District / city", "Payment received", "Date", "Mode", "Contact number", "Notes"]
        .map(quote)
        .join(","),
    );
    payments.forEach((payment: Payment) => {
      const show = shows.find((s) => s.id === payment.showId);
      lines.push(
        [
          show?.client ?? "",
          show?.location ?? "",
          payment.amount,
          formatDate(payment.date),
          PAYMENT_MODES[payment.mode],
          show?.contactPhone || show?.contact || "",
          payment.notes,
        ]
          .map(quote)
          .join(","),
      );
    });

    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `flybit-shows-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
      <SiteHeader
        title="Shows"
        subtitle="Every booking from first inquiry to closed — with payments and MoCA paperwork"
        actions={
          <>
            <button
              type="button"
              onClick={exportCsv}
              className="rounded-md bg-neutral-100 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-200"
            >
              Export CSV
            </button>
            {ready && (
              <DronesAvailableBox
                value={dronesAvailable}
                short={shortCount}
                canEdit={canEditShow}
                active={filters.drones === "short"}
                onSave={setDronesAvailable}
                onShowShort={() =>
                  setFilters((prev) =>
                    prev.drones === "short" ? { ...prev, drones: "all" } : { ...prev, drones: "short", status: "open" },
                  )
                }
              />
            )}
            {canCreate && (
              <button
                type="button"
                onClick={() => setDialog({ kind: "import" })}
                className="rounded-md bg-neutral-100 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-200"
              >
                Import
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                onClick={() => setDialog({ kind: "show", show: null })}
                className="rounded-md bg-neutral-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-neutral-800"
              >
                + New inquiry
              </button>
            )}
          </>
        }
      />

      {storeError && (
        <div className="rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700">{storeError}</div>
      )}

      {!ready ? (
        <div className="card flex h-24 items-center justify-center text-sm text-neutral-500">
          Loading the desk from Firebase…
        </div>
      ) : (
        <>
          <PipelineStrip
            shows={shows}
            payments={payments}
            active={filters.status}
            onPick={(status) => setFilters((prev) => ({ ...prev, status }))}
          />

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
                Shows
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500 font-mono">
                <span>
                  {visible.length} of {shows.length} show{shows.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            <Filters filters={filters} pilots={pilots} dronesAvailable={dronesAvailable} onChange={setFilters} />

            <ShowTable
              shows={visible}
              clients={clients}
              pilots={pilots}
              payments={payments}
              total={shows.length}
              canEdit={canEditShow}
              canDelete={canDeleteShow}
              canDocuments={canDocuments}
              onOpen={(show) => setDialog({ kind: "detail", show })}
              onEdit={(show) => setDialog({ kind: "show", show })}
              onDelete={handleDelete}
              onPayments={(show) => setDialog({ kind: "payments", show })}
              canExpense={canExpense}
              onExpense={(show) => setDialog({ kind: "expense", show, backToDetail: false })}
              onDocuments={(show) => setDialog({ kind: "documents", show })}
            />
          </section>
        </>
      )}

      {dialog.kind === "import" && (
        <ImportShowsDialog
          shows={shows}
          onDone={(count) => {
            setDialog({ kind: "none" });
            window.alert(`${count} row${count === 1 ? "" : "s"} imported.`);
          }}
          onClose={() => setDialog({ kind: "none" })}
        />
      )}

      {dialog.kind === "detail" && (
        <ShowDetailDialog
          key={dialog.show.id}
          show={live(dialog.show)}
          clients={clients}
          pilots={pilots}
          payments={payments}
          canEdit={canEditShow}
          canDocuments={canDocuments}
          canInvoice={can("invoices", "create")}
          canQuote={can("quotations", "create")}
          canExpense={canExpense}
          onStage={(status) => setShowStatus(dialog.show.id, status)}
          onEdit={() => setDialog({ kind: "show", show: live(dialog.show) })}
          onPayments={() => setDialog({ kind: "payments", show: dialog.show })}
          onExpense={() => setDialog({ kind: "expense", show: dialog.show, backToDetail: true })}
          onDocuments={() => setDialog({ kind: "documents", show: dialog.show })}
          onClose={() => setDialog({ kind: "none" })}
        />
      )}

      {dialog.kind === "show" && (
        <ShowDialog
          key={dialog.show?.id ?? "new"}
          show={dialog.show}
          clients={clients}
          pilots={pilots}
          places={places}
          canCreateClient={can("clients", "create")}
          onCreateClient={(draft) => upsertClient(draft, null)}
          onSave={(draft, id) => {
            upsertShow(draft, id);
            setDialog({ kind: "none" });
          }}
          onDelete={handleDelete}
          onClose={() => setDialog({ kind: "none" })}
        />
      )}

      {dialog.kind === "payments" && (
        <PaymentsDialog
          key={dialog.show.id}
          show={live(dialog.show)}
          payments={payments}
          canEdit={can("finance", "create")}
          canRemove={can("finance", "delete")}
          onAdd={addPayment}
          onRemove={removePayment}
          onClose={() => setDialog({ kind: "none" })}
        />
      )}

      {dialog.kind === "expense" && (
        <ExpenseDialog
          key={dialog.show.id}
          expense={null}
          shows={shows}
          team={members}
          showId={dialog.show.id}
          canDelete={false}
          expenses={expenses}
          canRemoveExisting={can("finance", "delete")}
          canEditExisting={can("finance", "edit")}
          onRemoveExisting={(expense) => removeExpense(expense.id)}
          onSave={(draft, id) => {
            upsertExpense(draft, id);
            setDialog(
              dialog.backToDetail ? { kind: "detail", show: dialog.show } : { kind: "none" },
            );
          }}
          onDelete={(expense) => removeExpense(expense.id)}
          onClose={() =>
            setDialog(dialog.backToDetail ? { kind: "detail", show: dialog.show } : { kind: "none" })
          }
        />
      )}

      {dialog.kind === "documents" && settings && (
        <DocumentsDialog
          key={dialog.show.id}
          show={live(dialog.show)}
          settings={settings}
          pilots={pilots}
          onClose={() => setDialog({ kind: "none" })}
        />
      )}
    </div>
  );
}
