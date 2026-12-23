"use client";

import * as React from "react";
import { ChevronDown, Plus } from "lucide-react";
import { ExpenseSheet } from "@/components/expenses/expense-sheet";
import { Button, Segmented } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/rewards/periods";
import { personalTripExpenses } from "@/lib/trip-personal-expenses";
import type { TripDetail, TripExpense } from "@/lib/trips";

export function TripPersonalExpenses({ detail, onAddPersonalExpense, onLinkExpense }: {
  detail: TripDetail;
  onAddPersonalExpense?: () => void;
  onLinkExpense?: (entry: TripExpense) => void;
}) {
  const [filter, setFilter] = React.useState<"all" | "mine" | "others">("all");
  const [reviewId, setReviewId] = React.useState<string | null>(null);
  const personal = React.useMemo(() => personalTripExpenses(detail), [detail]);
  const names = new Map(detail.members.map(m => [m.id, m.isSelf ? "You" : m.name]));
  const entries = personal.entries.filter(row => filter === "all" || row.selfPaid === (filter === "mine"));
  const active = !!personal.self && !detail.trip.archivedAt;

  return <section className="panel min-w-0" aria-label="My expenses">
    <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
      <div><h2 className="panel-title">My expenses</h2><p className="hint mt-1">Your purchases and your share of bills paid by others.</p></div>
      {active && onAddPersonalExpense && <Button type="button" size="sm" onClick={onAddPersonalExpense}><Plus className="size-4" />Add my expense</Button>}
    </div>
    <dl className="mx-4 mb-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-sunken p-3 sm:mx-5 sm:grid-cols-3 sm:p-4">
      <div className="min-w-0"><dt className="text-xs text-ink-2">Your share</dt><dd className="figure mt-1 break-words text-lg sm:text-xl">{formatMoney(personal.sharePaise)}</dd></div>
      <div className="min-w-0"><dt className="text-xs text-ink-2">Paid by you</dt><dd className="figure mt-1 break-words text-lg sm:text-xl">{formatMoney(personal.paidPaise)}</dd></div>
      <div className="col-span-2 min-w-0 sm:col-span-1"><dt className="text-xs text-ink-2">Your share paid by others</dt><dd className="figure mt-1 break-words text-lg sm:text-xl">{formatMoney(personal.coveredByOthersPaise)}</dd></div>
    </dl>
    {personal.entries.length > 0 && <div className="px-4 pb-3 sm:px-5"><Segmented ariaLabel="Filter my trip expenses" value={filter} onChange={setFilter}
      options={[{ value: "all", label: "All" }, { value: "mine", label: "I paid" }, { value: "others", label: "Others paid" }]} /></div>}
    <ul className="divide-y divide-rule border-t border-rule">
      {entries.map(({ expense, selfPaid, sharePaise }) => <li key={expense.id}>
        <details className="group px-4 sm:px-5">
          <summary className="flex min-h-16 cursor-pointer list-none items-center gap-2 py-3 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{expense.title}</p><p className="mt-1 break-words text-xs text-ink-2">{formatDate(expense.occurredAt)} · {selfPaid ? "You paid" : `Paid by ${names.get(expense.paidByMemberId) ?? "member"}`}</p></div>
            <div className="max-w-[43%] text-right"><p className="text-xs text-ink-2">Your share</p><p className="mt-1 break-words text-sm font-semibold tnum">{formatMoney(sharePaise)}</p></div>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-2 group-open:rotate-180" />
          </summary>
          <div className="mb-4 rounded-lg border border-rule p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-1"><span className="text-sm font-medium">Bill total</span><span className="text-sm font-semibold tnum">{formatMoney(expense.amountPaise)}</span></div>
            <p className="mt-0.5 text-xs text-ink-2">{expense.category}</p>
            <dl aria-label="Member shares" className="mt-2 border-t border-rule pt-1">{expense.splits.map(split => <div key={split.memberId} className="flex items-baseline justify-between gap-2 py-1 text-sm">
              <dt className="min-w-0 break-words text-ink-2">{names.get(split.memberId) ?? "Member"}</dt><dd className="tnum">{formatMoney(split.amountPaise)}</dd>
            </div>)}</dl>
            {selfPaid && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-2">
              <span className="text-xs text-ink-2">{expense.expenseId ? "Linked to your Expenses" : expense.payment ? "Personal filing pending" : "Recorded in trip only"}</span>
              {expense.expenseId ? <Button size="sm" type="button" onClick={() => setReviewId(expense.expenseId!)}>View expense</Button>
                : active && onLinkExpense && <Button size="sm" type="button" onClick={() => onLinkExpense(expense)}>{expense.payment ? "Retry filing" : "Link to Expenses"}</Button>}
            </div>}
          </div>
        </details>
      </li>)}
    </ul>
    {!entries.length && <p role="status" className="p-4 text-sm text-ink-2 sm:p-5">{filter === "mine" ? "You haven’t paid for any trip expenses yet." : filter === "others" ? "Nobody else has covered a share for you yet." : "No expenses for you yet. Add a purchase or include yourself in a split."}</p>}
    {reviewId && <ExpenseSheet expenseId={reviewId} open onOpenChange={open => { if (!open) setReviewId(null); }} />}
  </section>;
}
