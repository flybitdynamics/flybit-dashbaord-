"use client";

import { useRef, useState } from "react";
import { EXPENSE_CATEGORIES, Expense, ExpenseCategory, emptyExpense } from "../../lib/finance";
import { Show, formatMoney } from "../../lib/types";
import { TeamMember } from "../../lib/team";
import { Field, Modal, inputClass } from "../Modal";
import { FileUpload } from "../FileUpload";

type Draft = Omit<Expense, "id">;

function toDraft(expense: Expense | null): Draft {
  if (!expense) return emptyExpense();
  const { id: _id, ...rest } = expense;
  void _id;
  return rest;
}

export function ExpenseDialog({
  expense,
  shows,
  team = [],
  showId,
  onSave,
  onDelete,
  canDelete = true,
  onClose,
  expenses = [],
  canRemoveExisting = false,
  onRemoveExisting,
  canEditExisting = false,
}: {
  expense: Expense | null;
  shows: Show[];
  team?: TeamMember[];
  /** Prefills “Against a show” when logging a new expense from a show. */
  showId?: string;
  onSave: (draft: Draft, id: string | null) => void;
  onDelete: (expense: Expense) => void;
  canDelete?: boolean;
  onClose: () => void;
  /** Expenses already recorded; the ones for the chosen show are listed below the form. */
  expenses?: Expense[];
  canRemoveExisting?: boolean;
  onRemoveExisting?: (expense: Expense) => void;
  /** Lets the listed expenses be opened in this form and changed. */
  canEditExisting?: boolean;
}) {
  const startDraft = (): Draft => {
    const base = toDraft(expense);
    if (!expense && showId) return { ...base, showId };
    return base;
  };
  /** The expense the form is changing; null while adding a new one. */
  const [current, setCurrent] = useState<Expense | null>(expense);
  const [draft, setDraft] = useState<Draft>(startDraft);
  const formRef = useRef<HTMLFormElement>(null);

  // Kept as typed, so "345." or "0.5" stay on screen while you type.
  const [amountText, setAmountText] = useState(() => (draft.amount ? String(draft.amount) : ""));

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  /** Opens a listed expense in the form. */
  function editExisting(x: Expense) {
    setCurrent(x);
    setDraft(toDraft(x));
    setAmountText(x.amount ? String(x.amount) : "");
    formRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Back to adding a new expense, keeping the show that was picked. */
  function backToNew() {
    const showOf = draft.showId;
    setCurrent(expense);
    const next = expense ? toDraft(expense) : { ...emptyExpense(), showId: showOf };
    setDraft(next);
    setAmountText(next.amount ? String(next.amount) : "");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.amount || draft.amount <= 0) return;
    onSave({ ...draft, description: draft.description.trim() }, current?.id ?? null);
  }

  const fromList = current !== null && current !== expense;
  const mayDelete = current !== null && (fromList ? canRemoveExisting && !!onRemoveExisting : canDelete);

  return (
    <Modal
      title={current ? "Edit expense" : "Add expense"}
      subtitle="Salary and commission are worked out automatically — record everything else here."
      onClose={onClose}
      footer={
        <>
          <span className="tnum font-mono text-xs text-neutral-600">
            {draft.amount > 0 ? formatMoney(draft.amount) : "No amount"}
          </span>
          <div className="ml-auto flex gap-2">
            {current && mayDelete && (
              <button
                type="button"
                onClick={() => {
                  if (!fromList) return onDelete(current);
                  if (!window.confirm(`Delete the ${formatMoney(current.amount)} expense? This cannot be undone.`)) return;
                  onRemoveExisting?.(current);
                  backToNew();
                }}
                className="rounded-md bg-white px-3 py-1.5 text-sm text-red-600 hover:bg-red-50"
              >
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-md bg-neutral-100 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="expense-form"
              className="rounded-md bg-neutral-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-neutral-800"
            >
              {current ? "Save changes" : "Save expense"}
            </button>
          </div>
        </>
      }
    >
      <form
        ref={formRef}
        id="expense-form"
        onSubmit={submit}
        className="grid max-h-[65vh] grid-cols-1 gap-3.5 overflow-y-auto p-5 sm:grid-cols-2"
      >
        {fromList && (
          <div className="sm:col-span-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">
            Editing the {formatMoney(current.amount)} expense from {current.date || "no date"}.
            <button type="button" onClick={backToNew} className="ml-auto text-xs font-medium underline underline-offset-2 hover:text-amber-700">
              {expense ? "Back to the expense I opened" : "Add a new expense instead"}
            </button>
          </div>
        )}
        <Field label="Amount (₹)" htmlFor="e-amount">
          <input
            id="e-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            required
            className={inputClass}
            value={amountText}
            onChange={(e) => {
              // Digits and one decimal point, up to two places (paise).
              const text = e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1").replace(/(\.\d{2})\d+$/, "$1");
              setAmountText(text);
              set("amount", Math.round((parseFloat(text) || 0) * 100) / 100);
            }}
            placeholder="12000 or 345.34"
          />
        </Field>

        <Field label="Date" htmlFor="e-date">
          <input
            id="e-date"
            type="date"
            className={inputClass}
            value={draft.date}
            onChange={(e) => set("date", e.target.value)}
          />
        </Field>

        <Field label="Category" htmlFor="e-category">
          <select
            id="e-category"
            className={inputClass}
            value={draft.category}
            onChange={(e) => set("category", e.target.value as ExpenseCategory)}
          >
            {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]).map((key) => (
              <option key={key} value={key}>
                {EXPENSE_CATEGORIES[key]}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="Against a show"
          htmlFor="e-show"
          hint="Leave blank for general overheads."
        >
          <select
            id="e-show"
            className={inputClass}
            value={draft.showId}
            onChange={(e) => set("showId", e.target.value)}
          >
            <option value="">General overhead</option>
            {shows.map((show) => (
              <option key={show.id} value={show.id}>
                {show.location} — {show.client || "no client"} ({show.showDate})
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="Paid to / Employee"
          htmlFor="e-paidto"
          hint="Employee or vendor who received the payment."
        >
          <input
            id="e-paidto"
            list="team-members-list"
            className={inputClass}
            value={draft.paidTo || ""}
            onChange={(e) => set("paidTo", e.target.value)}
            placeholder="Select employee or type name"
          />
          <datalist id="team-members-list">
            {team.map((m) => (
              <option key={m.id} value={m.name}>
                {m.name} ({m.role})
              </option>
            ))}
          </datalist>
        </Field>

        <Field label="Description" htmlFor="e-desc" wide>
          <input
            id="e-desc"
            className={inputClass}
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Van hire to Bharuch and back"
          />
        </Field>

        <div className="sm:col-span-2 pt-2 border-t border-neutral-100">
          <FileUpload
            key={current?.id ?? "new"}
            label="Attach Receipt / Invoice Document (Cloudflare R2)"
            folder="CRM"
            initialUrl={draft.receiptUrl || ""}
            onUploadComplete={(url) => set("receiptUrl", url)}
            onRemove={() => set("receiptUrl", "")}
          />
        </div>

        <ExistingExpenses
          expenses={expenses.filter((x) => x.showId === draft.showId && x.id !== current?.id)}
          title={
            draft.showId
              ? `Already added for ${shows.find((s) => s.id === draft.showId)?.client || "this show"}`
              : "Already added as general overhead"
          }
          canRemove={canRemoveExisting && !!onRemoveExisting}
          onRemove={onRemoveExisting}
          onEdit={canEditExisting ? editExisting : undefined}
        />
      </form>
    </Modal>
  );
}

const shortDate = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/** The expenses already recorded against the show being expensed, newest first. */
function ExistingExpenses({
  expenses,
  title,
  canRemove,
  onRemove,
  onEdit,
}: {
  expenses: Expense[];
  title: string;
  canRemove: boolean;
  onRemove?: (expense: Expense) => void;
  onEdit?: (expense: Expense) => void;
}) {
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
  const total = sorted.reduce((sum, x) => sum + (x.amount || 0), 0);
  return (
    <div className="sm:col-span-2 flex flex-col gap-2 border-t border-neutral-100 pt-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">{title}</span>
        {sorted.length > 0 && (
          <span className="tnum font-mono text-xs text-neutral-600">
            {sorted.length} {sorted.length === 1 ? "expense" : "expenses"} · {formatMoney(total)}
          </span>
        )}
      </div>
      {sorted.length === 0 ? (
        <p className="rounded-lg bg-neutral-50 px-3 py-3 text-xs text-neutral-500">Nothing added yet. This will be the first.</p>
      ) : (
        <div className="overflow-hidden rounded-lg ring-1 ring-neutral-200">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-neutral-50 text-[11px] uppercase tracking-wider text-neutral-500">
              <tr>
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium">Paid to · description</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="w-px px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((x) => (
                <tr
                  key={x.id}
                  title={onEdit ? "Click to edit this expense" : undefined}
                  onClick={onEdit ? () => onEdit(x) : undefined}
                  className={`border-t border-neutral-100 align-top ${onEdit ? "cursor-pointer hover:bg-neutral-50" : ""}`}
                >
                  <td className="tnum whitespace-nowrap px-3 py-2 font-mono text-xs text-neutral-600">
                    {x.date ? shortDate.format(new Date(`${x.date}T00:00:00`)) : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-neutral-700">{EXPENSE_CATEGORIES[x.category] ?? x.category}</td>
                  <td className="px-3 py-2 text-neutral-700">
                    {x.paidTo && <span className="font-medium text-neutral-900">{x.paidTo}</span>}
                    {x.paidTo && x.description && " · "}
                    {x.description || (!x.paidTo && <span className="text-neutral-400">—</span>)}
                    {x.receiptUrl && (
                      <a href={x.receiptUrl} target="_blank" rel="noreferrer" className="ml-1.5 text-xs text-sky-700 underline">
                        receipt
                      </a>
                    )}
                  </td>
                  <td className="tnum whitespace-nowrap px-3 py-2 text-right font-mono text-neutral-900">{formatMoney(x.amount)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                    {onEdit && (
                      <button
                        type="button"
                        title="Edit this expense"
                        onClick={() => onEdit(x)}
                        className="rounded px-1.5 py-0.5 text-xs text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                      >
                        Edit
                      </button>
                    )}
                    {canRemove && (
                      <button
                        type="button"
                        title="Delete this expense"
                        onClick={() => {
                          if (window.confirm(`Delete the ${formatMoney(x.amount)} ${EXPENSE_CATEGORIES[x.category] ?? ""} expense? This cannot be undone.`)) onRemove?.(x);
                        }}
                        className="rounded px-1.5 py-0.5 text-xs text-neutral-400 hover:bg-red-50 hover:text-red-600"
                      >
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
