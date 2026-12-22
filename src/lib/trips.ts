export interface Trip {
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

function suggestSettlements(members: TripMemberBalance[]): TripSettlementSuggestion[] {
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
  let outstandingPaise = 0;
  for (const m of members) {
    m.netPaise = m.paidPaise - m.sharePaise + m.sentPaise - m.receivedPaise;
    outstandingPaise += Math.max(0, m.netPaise);
  }
  return {
    totalSpentPaise,
    totalSettledPaise,
    outstandingPaise,
    memberCount: detail.members.filter(member => !member.departedAt).length,
    expenseCount: detail.expenses.length,
    averageExpensePaise: detail.expenses.length ? Math.round(totalSpentPaise / detail.expenses.length) : 0,
    members,
    categories: [...categoryTotals].map(([category, amountPaise]) => ({ category, amountPaise }))
      .sort((a, b) => b.amountPaise - a.amountPaise || a.category.localeCompare(b.category)),
    suggestions: suggestSettlements(members),
  };
}
