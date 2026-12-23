import type { TripDetail, TripExpense } from "./trips";

export interface PersonalTripEntry {
  expense: TripExpense;
  selfPaid: boolean;
  sharePaise: number;
}

/** Use the viewer's seat, including for accounts that joined another person's trip. */
export function personalTripExpenses(detail: TripDetail) {
  const self = detail.members.find(member => member.isSelf && !member.departedAt);
  const entries: PersonalTripEntry[] = [];
  let paidPaise = 0, sharePaise = 0, coveredByOthersPaise = 0;
  // Newest additions appear first when multiple purchases share a date.
  if (self) for (let i = detail.expenses.length - 1; i >= 0; i--) {
    const expense = detail.expenses[i];
    const selfPaid = expense.paidByMemberId === self.id;
    const share = expense.splits.find(split => split.memberId === self.id)?.amountPaise ?? 0;
    if (!selfPaid && share === 0) continue;
    entries.push({ expense, selfPaid, sharePaise: share });
    if (selfPaid) paidPaise += expense.amountPaise;
    else coveredByOthersPaise += share;
    sharePaise += share;
  }
  entries.sort((a, b) => b.expense.occurredAt.localeCompare(a.expense.occurredAt));
  return { self, entries, paidPaise, sharePaise, coveredByOthersPaise };
}
