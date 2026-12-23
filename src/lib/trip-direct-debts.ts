import type { TripDetail, TripSettlementSuggestion } from "./trips";

type Debt = TripSettlementSuggestion;

/** Offset opposite obligations between the same two people, down to the paise. */
class PairDebts {
  private readonly owed = new Map<string, Map<string, number>>();

  get(from: string, to: string) {
    return this.owed.get(from)?.get(to) ?? 0;
  }

  add(from: string, to: string, amount: number) {
    if (!amount || from === to) return;
    const net = this.get(from, to) - this.get(to, from) + amount;
    this.owed.get(from)?.delete(to);
    this.owed.get(to)?.delete(from);
    if (net === 0) return;
    const payer = net > 0 ? from : to;
    if (!this.owed.has(payer)) this.owed.set(payer, new Map());
    this.owed.get(payer)!.set(net > 0 ? to : from, Math.abs(net));
  }

  private path(from: string, to: string): string[] {
    const queue = [from];
    const previous = new Map([[from, from]]);
    for (let i = 0; i < queue.length; i++) {
      for (const next of this.owed.get(queue[i])?.keys() ?? []) {
        if (previous.has(next)) continue;
        previous.set(next, queue[i]);
        if (next === to) {
          const path = [to];
          while (path[path.length - 1] !== from) path.push(previous.get(path[path.length - 1])!);
          return path.reverse();
        }
        queue.push(next);
      }
    }
    return [];
  }

  private firstDebtor(member: string) {
    for (const [payer, debts] of this.owed) if (debts.has(member)) return payer;
  }

  pay({ fromMemberId: from, toMemberId: to, amountPaise }: Debt) {
    let left = amountPaise;
    // Prefer the original bill or a chain of bills connecting these members.
    while (left > 0) {
      const path = this.path(from, to);
      if (!path.length) break;
      let paid = left;
      for (let i = 1; i < path.length; i++) paid = Math.min(paid, this.get(path[i - 1], path[i]));
      for (let i = 1; i < path.length; i++) this.add(path[i - 1], path[i], -paid);
      left -= paid;
    }
    // A group-wide payment can also cross two separate sets of bills.
    // Transfer the corresponding unpaid claim; unrelated bills keep their payees.
    while (left > 0) {
      const creditor = this.owed.get(from)?.keys().next().value;
      const debtor = this.firstDebtor(to);
      if (!creditor || !debtor) {
        // Legacy payments have no entry sequence; later bills can offset an
        // original claim before that payment is replayed. Keep the signed balance.
        this.add(from, to, -left);
        break;
      }
      const paid = Math.min(left, this.get(from, creditor), this.get(debtor, to));
      this.add(from, creditor, -paid);
      this.add(debtor, to, -paid);
      this.add(debtor, creditor, paid);
      left -= paid;
    }
  }

  bypassFormerMember(id: string) {
    // A member could have left under net settlement with equal amounts owed
    // and receivable. Their former counterparties now settle with each other.
    for (;;) {
      const creditor = this.owed.get(id)?.keys().next().value;
      const debtor = this.firstDebtor(id);
      if (!creditor || !debtor) return;
      const amount = Math.min(this.get(debtor, id), this.get(id, creditor));
      this.add(debtor, id, -amount);
      this.add(id, creditor, -amount);
      this.add(debtor, creditor, amount);
    }
  }

  entries(): Debt[] {
    return Array.from(this.owed).flatMap(([fromMemberId, debts]) =>
      Array.from(debts, ([toMemberId, amountPaise]) => ({ fromMemberId, toMemberId, amountPaise })));
  }
}

export function directTripDebts(detail: TripDetail) {
  const debts = new PairDebts();
  let next = 0;
  function addExpensesThrough(count: number) {
    while (next < count && next < detail.expenses.length) {
      const expense = detail.expenses[next++];
      for (const split of expense.splits) debts.add(split.memberId, expense.paidByMemberId, split.amountPaise);
    }
  }
  for (const payment of detail.settlements) {
    addExpensesThrough(payment.expenseCountAtPayment ?? detail.expenses.length);
    debts.pay(payment);
  }
  addExpensesThrough(detail.expenses.length);
  for (const member of detail.members) if (member.departedAt) debts.bypassFormerMember(member.id);
  return debts.entries();
}
