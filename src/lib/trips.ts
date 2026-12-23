import { directTripDebts } from "./trip-direct-debts";

export interface Trip {
  /** Older trips used group-wide settlement suggestions. */
  simplifyDebts?: boolean;
  archivedAt?: string;
  id: string;
  name: string;
  destination: string;
  startDate: string | null;
  endDate: string | null;
}

export interface TripMember {
  id: string;
  name: string;
  isSelf: boolean;
  /** A former member retains their original seat in the trip's activity. */
  departedAt?: string;
  isOrganizer?: boolean;
  linked?: boolean;
  accessState?: "active" | "suspended";
  inviteExpiresAt?: string;
  paymentContact?: TripPaymentContact;
}

export interface TripPaymentContact {
  upiId?: string;
  /** Indian mobile number, stored as ten digits. */
  phone?: string;
}

export type TripSplitMode = "equal" | "exact" | "percent" | "shares";

export interface TripSplitInput {
  memberId: string;
  /** 1 for equal splits, paise for exact, basis points for percent, or whole shares. */
  value: number;
}

export interface TripSplit extends TripSplitInput {
  amountPaise: number;
}

export interface TripPayment {
  accountId?: string | null;
  instrumentId?: string | null;
  categorySlug: string;
  channel?: "offline" | "online" | "upi";
  paymentAppSlug?: string | null;
  merchantSlug?: string | null;
  merchantName?: string;
  flags?: Record<string, boolean>;
  rewardOverridePaise?: number | null;
}

export interface TripExpenseDraft {
  payment?: TripPayment;
  title: string;
  amountPaise: number;
  paidByMemberId: string;
  occurredAt: string;
  category: string;
  splitMode: TripSplitMode;
  splits: TripSplitInput[];
}

export interface TripExpense extends TripExpenseDraft {
  id: string;
  /** Present once the personal expense was saved successfully. */
  expenseId?: string;
  splits: TripSplit[];
}

export interface TripSettlementDraft {
  /** Private to the recipient, optional for a trip-only settlement. */
  receivedAccountId?: string;
  fromMemberId: string;
  toMemberId: string;
  amountPaise: number;
  occurredAt: string;
  note: string;
}

export interface TripSettlement extends TripSettlementDraft {
  id: string;
  /** Number of bills on the ledger when this payment was recorded. */
  expenseCountAtPayment?: number;
}

export interface TripDetail {
  role?: "owner" | "member";
  trip: Trip;
  members: TripMember[];
  expenses: TripExpense[];
  settlements: TripSettlement[];
}

export interface TripSummary {
  role?: "owner" | "member";
  shared?: boolean;
  selfNetPaise?: number;
  selfToPayPaise?: number;
  selfToReceivePaise?: number;
  trip: Trip;
  members: TripMember[];
  memberCount: number;
  totalSpentPaise: number;
  selfSharePaise: number;
  expenseCount: number;
}

/** Largest remainder allocation keeps every paise, including on uneven splits. */
export function allocateTripSplits(
  amountPaise: number,
  mode: TripSplitMode,
  inputs: readonly TripSplitInput[],
): TripSplit[] {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error("Enter an expense amount of at least one paise.");
  }
  if (!inputs.length) throw new Error("Select at least one trip member.");
  const memberIds = new Set<string>();
  let total = 0n;
  for (const { memberId, value } of inputs) {
    if (!memberId.trim() || memberIds.has(memberId)) {
      throw new Error("Select each trip member only once.");
    }
    memberIds.add(memberId);
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error("Enter a valid split for each selected member.");
    }
    if (mode === "shares" && value === 0) throw new Error("Enter at least one share per selected member.");
    if (mode === "equal" && value !== 1) throw new Error("Each member gets one share in an equal split.");
    total += BigInt(value);
  }

  if (mode === "exact") {
    if (total !== BigInt(amountPaise)) throw new Error("The split amounts must add up to the expense.");
    return inputs.map((input) => ({ ...input, amountPaise: input.value }));
  }
  if (mode === "percent" && total !== 10000n) throw new Error("The percentages must add up to 100%.");
  const remainders: { index: number; remainder: bigint; memberId: string }[] = [];
  let allocated = 0;
  const splits = inputs.map((input, index) => {
    const product = BigInt(amountPaise) * BigInt(input.value);
    const part = Number(product / total);
    allocated += part;
    remainders.push({ index, remainder: product % total, memberId: input.memberId });
    return { ...input, amountPaise: part };
  });

  // Break ties by stable member ID so form order never changes who gets a paise.
  remainders.sort((a, b) =>
    a.remainder === b.remainder
      ? a.memberId.localeCompare(b.memberId)
      : a.remainder > b.remainder ? -1 : 1,
  );
  for (let i = 0; i < amountPaise - allocated; i++) splits[remainders[i].index].amountPaise++;
  return splits;
}

export interface TripMemberBalance {
  memberId: string;
  paidPaise: number;
  sharePaise: number;
  sentPaise: number;
  receivedPaise: number;
  /** Positive means this member should receive money. */
  netPaise: number;
}

export type TripSettlementSuggestion = Pick<TripSettlementDraft, "fromMemberId" | "toMemberId" | "amountPaise">;

export function settlementLimit(from: string, to: string, net: Readonly<Record<string, number>>, direct?: TripSettlementSuggestion[]) {
  if (direct) return direct.find(p => p.fromMemberId === from && p.toMemberId === to)?.amountPaise ?? 0;
  return Math.max(0, Math.min(-net[from], net[to]));
}

function matchBalances(members: TripMemberBalance[]): TripSettlementSuggestion[] {
  const ordered = [...members].sort((a, b) => Math.abs(b.netPaise) - Math.abs(a.netPaise));
  const debtors = ordered.filter((m) => m.netPaise < 0).map((m) => ({ id: m.memberId, left: -m.netPaise }));
  const creditors = ordered.filter((m) => m.netPaise > 0).map((m) => ({ id: m.memberId, left: m.netPaise }));
  const suggestions: TripSettlementSuggestion[] = [];
  // Pair equal balances first. This can settle two people in a single payment.
  const exactCredits = new Map<number, typeof creditors>();
  for (const credit of creditors) {
    const matches = exactCredits.get(credit.left);
    if (matches) matches.push(credit);
    else exactCredits.set(credit.left, [credit]);
  }
  for (const debtor of debtors) {
    const match = exactCredits.get(debtor.left)?.pop();
    if (match) {
      suggestions.push({ fromMemberId: debtor.id, toMemberId: match.id, amountPaise: debtor.left });
      debtor.left = 0;
      match.left = 0;
    }
  }
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const from = debtors[d];
    const to = creditors[c];
    if (!from.left) { d++; continue; }
    if (!to.left) { c++; continue; }
    const amountPaise = Math.min(from.left, to.left);
    suggestions.push({ fromMemberId: from.id, toMemberId: to.id, amountPaise });
    from.left -= amountPaise;
    to.left -= amountPaise;
    if (from.left === 0) d++;
    if (to.left === 0) c++;
  }
  return suggestions;
}

function suggestSettlements(members: TripMemberBalance[], detail?: TripDetail): TripSettlementSuggestion[] {
  const active = members.filter(m => m.netPaise !== 0);
  const greedy = matchBalances(active);
  const debtors = active.filter(m => m.netPaise < 0).length;
  if (greedy.length <= Math.max(debtors, active.length - debtors)) return greedy;
  if (active.length > 15) {
    if (!detail) return greedy;
    // Preserve separate groups when combining them would create extra payments.
    // Matching within each connected group takes at most one fewer transfers
    // than it has members, so it cannot exceed the number of direct debts.
    const neighbours = new Map(members.map(m => [m.memberId, new Set<string>()]));
    for (const debt of directTripDebts(detail)) {
      neighbours.get(debt.fromMemberId)!.add(debt.toMemberId);
      neighbours.get(debt.toMemberId)!.add(debt.fromMemberId);
    }
    const unvisited = new Set(neighbours.keys());
    const byId = new Map(members.map(m => [m.memberId, m]));
    const separate: TripSettlementSuggestion[] = [];
    for (const first of unvisited) {
      unvisited.delete(first);
      const group = [byId.get(first)!];
      for (const current of group) {
        for (const next of neighbours.get(current.memberId)!) {
          if (unvisited.delete(next)) group.push(byId.get(next)!);
        }
      }
      separate.push(...suggestSettlements(group));
    }
    return separate.length < greedy.length ? separate : greedy;
  }

  // A zero-sum group of k people can settle in k-1 payments. Find an ordering
  // with the most zero-sum boundaries using a bounded subset DP for small trips.
  const size = 1 << active.length;
  const sums = new Float64Array(size);
  const groups = new Uint8Array(size);
  const last = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = mask & -mask;
    sums[mask] = sums[mask ^ low] + active[31 - Math.clz32(low)].netPaise;
    let best = -1;
    for (let remaining = mask; remaining; remaining &= remaining - 1) {
      const bit = remaining & -remaining;
      if (groups[mask ^ bit] > best) {
        best = groups[mask ^ bit];
        last[mask] = 31 - Math.clz32(bit);
      }
    }
    groups[mask] = best + Number(sums[mask] === 0);
  }
  if (active.length - groups[size - 1] >= greedy.length) return greedy;
  const payments: TripSettlementSuggestion[] = [];
  let group: TripMemberBalance[] = [];
  for (let mask = size - 1; mask;) {
    const index = last[mask];
    group.push(active[index]);
    mask ^= 1 << index;
    if (sums[mask] === 0) {
      payments.push(...matchBalances(group));
      group = [];
    }
  }
  return payments;
}

export function tripStats(detail: TripDetail) {
  const balances = new Map<string, TripMemberBalance>(detail.members.map(({ id }) => [
    id, { memberId: id, paidPaise: 0, sharePaise: 0, sentPaise: 0, receivedPaise: 0, netPaise: 0 },
  ]));
  const member = (id: string) => {
    const balance = balances.get(id);
    if (!balance) throw new Error("Trip activity refers to an unknown member.");
    return balance;
  };
  const categoryTotals = new Map<string, number>();
  let totalSpentPaise = 0;
  for (const expense of detail.expenses) {
    totalSpentPaise += expense.amountPaise;
    member(expense.paidByMemberId).paidPaise += expense.amountPaise;
    for (const split of expense.splits) member(split.memberId).sharePaise += split.amountPaise;
    categoryTotals.set(expense.category, (categoryTotals.get(expense.category) ?? 0) + expense.amountPaise);
  }
  let totalSettledPaise = 0;
  for (const settlement of detail.settlements) {
    totalSettledPaise += settlement.amountPaise;
    member(settlement.fromMemberId).sentPaise += settlement.amountPaise;
    member(settlement.toMemberId).receivedPaise += settlement.amountPaise;
  }
  const members = [...balances.values()];
  for (const m of members) {
    m.netPaise = m.paidPaise - m.sharePaise + m.sentPaise - m.receivedPaise;
  }
  const suggestions = detail.trip.simplifyDebts === false ? directTripDebts(detail) : suggestSettlements(members, detail);
  return {
    totalSpentPaise,
    totalSettledPaise,
    outstandingPaise: suggestions.reduce((sum, p) => sum + p.amountPaise, 0),
    memberCount: detail.members.filter(member => !member.departedAt).length,
    expenseCount: detail.expenses.length,
    averageExpensePaise: detail.expenses.length ? Math.round(totalSpentPaise / detail.expenses.length) : 0,
    members,
    categories: [...categoryTotals].map(([category, amountPaise]) => ({ category, amountPaise }))
      .sort((a, b) => b.amountPaise - a.amountPaise || a.category.localeCompare(b.category)),
    suggestions,
  };
}
