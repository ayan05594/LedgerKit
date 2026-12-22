import assert from "node:assert/strict";
import test from "node:test";
import { allocateTripSplits, tripStats, type TripDetail, type TripExpense } from "../src/lib/trips";
import { upiPaymentQuery } from "../src/lib/upi-payment";

test("UPI handoff encodes the saved address, recipient and exact amount", () => {
  const query = upiPaymentQuery(" TRAVELLER@BANK ", "Neel & Co +1", 216001);
  assert.ok(query);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(query)), {
    pa: "traveller@bank", pn: "Neel & Co +1", am: "2160.01", cu: "INR",
  });
  assert.equal(new URLSearchParams(upiPaymentQuery("a@bank", "A", 1)!).get("am"), "0.01");
  for (const invalid of ["9876543210", "upi://pay?pa=b@bank", "a@bank&pa=b@other"]) {
    assert.equal(upiPaymentQuery(invalid, "Neel", 100), null);
  }
  for (const invalid of [0, -1, Infinity, 0.5]) {
    assert.equal(upiPaymentQuery("a@bank", "A", invalid), null);
  }
});

const equal = ["ada", "bea", "cam"].map(memberId => ({ memberId, value: 1 }));

test("equal splits assign indivisible paise consistently regardless of form order", () => {
  const expected = [
    { memberId: "ada", value: 1, amountPaise: 34 },
    { memberId: "bea", value: 1, amountPaise: 33 },
    { memberId: "cam", value: 1, amountPaise: 33 },
  ];
  assert.deepEqual(allocateTripSplits(100, "equal", equal), expected);
  assert.deepEqual(allocateTripSplits(100, "equal", [...equal].reverse()), expected.reverse());
  assert.deepEqual(allocateTripSplits(1, "equal", equal).map(s => s.amountPaise), [1, 0, 0]);
});

test("exact amounts and hundredth-of-a-percent splits keep every paise", () => {
  const inputs = [{ memberId: "ada", value: 6667 }, { memberId: "bea", value: 3333 }];
  assert.deepEqual(allocateTripSplits(10000, "exact", inputs).map(s => s.amountPaise), [6667, 3333]);
  assert.deepEqual(allocateTripSplits(1999, "percent", inputs).map(s => s.amountPaise), [1333, 666]);
  const zero = [{ memberId: "ada", value: 0 }, { memberId: "bea", value: 10000 }];
  assert.deepEqual(allocateTripSplits(1, "percent", zero).map(s => s.amountPaise), [0, 1]);
});

test("share allocation handles products beyond safe floating point precision", () => {
  const inputs = [
    { memberId: "ada", value: Number.MAX_SAFE_INTEGER - 1 },
    { memberId: "bea", value: Number.MAX_SAFE_INTEGER },
  ];
  assert.deepEqual(allocateTripSplits(20001, "shares", inputs).map(s => s.amountPaise), [10000, 10001]);
  assert.deepEqual(allocateTripSplits(12, "shares", [
    { memberId: "ada", value: 1 }, { memberId: "bea", value: 2 },
  ]).map(s => s.amountPaise), [4, 8]);
});

test("invalid split input cannot produce a partially allocated expense", () => {
  assert.throws(() => allocateTripSplits(12000, "equal", []));
  for (const amount of [0, -1, 0.01, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => allocateTripSplits(amount, "equal", equal));
  }
  assert.throws(() => allocateTripSplits(10, "exact", equal));
  assert.throws(() => allocateTripSplits(10, "percent", equal));
  assert.throws(() => allocateTripSplits(10, "equal", [equal[0], equal[0]]));
  assert.throws(() => allocateTripSplits(10, "equal", [{ memberId: "", value: 1 }]));
  for (const value of [0, 0.5, -1, NaN, Infinity]) {
    assert.throws(() => allocateTripSplits(10, "shares", [{ memberId: "ada", value }]));
  }
});

const group: TripDetail = {
  trip: { id: "hill-trip", name: "Hill trip", destination: "Kochi", startDate: null, endDate: null },
  members: equal.map(({ memberId }) => ({ id: memberId, name: memberId, isSelf: memberId === "ada" })),
  expenses: [], settlements: [],
};

function expense(id: string, amountPaise: number, paidByMemberId: string, category: string): TripExpense {
  return {
    id, amountPaise, paidByMemberId, category, title: id, occurredAt: "2026-12-22",
    splitMode: "equal", splits: allocateTripSplits(amountPaise, "equal", equal),
  };
}

test("partial settle-ups reduce balances without inflating group spend or changing shares", () => {
  const detail: TripDetail = {
    ...group,
    expenses: [expense("dinner", 12000, "ada", "Food"), expense("taxi", 3000, "bea", "Travel")],
    settlements: [{
      id: "one", occurredAt: "2026-12-22", fromMemberId: "cam", toMemberId: "ada", amountPaise: 2000, note: "",
    }],
  };
  const stats = tripStats(detail);
  assert.equal(stats.totalSpentPaise, 15000);
  assert.equal(stats.totalSettledPaise, 2000);
  assert.equal(stats.averageExpensePaise, 7500);
  assert.equal(stats.outstandingPaise, 5000);
  assert.deepEqual(stats.members.map(m => m.netPaise), [5000, -2000, -3000]);
  assert.deepEqual(stats.categories, [{category: "Food", amountPaise: 12000}, {category: "Travel", amountPaise: 3000}]);
  assert.deepEqual(stats.suggestions, [
    { fromMemberId: "cam", toMemberId: "ada", amountPaise: 3000 },
    { fromMemberId: "bea", toMemberId: "ada", amountPaise: 2000 },
  ]);
  const settled = tripStats({ ...detail, settlements: [
    ...detail.settlements,
    ...stats.suggestions.map((s, i) => ({ ...s, id: String(i), occurredAt: "2026-12-23", note: "" })),
  ] });
  assert.equal(settled.totalSpentPaise, stats.totalSpentPaise);
  assert.equal(settled.outstandingPaise, 0);
  assert.deepEqual(settled.suggestions, []);
  assert.ok(settled.members.every(m => m.netPaise === 0));
});

test("a member can pay entirely for other members", () => {
  const meal = expense("dinner", 900, "ada", "Food");
  meal.splits = allocateTripSplits(900, "equal", equal.slice(1));
  const stats = tripStats({ ...group, expenses: [meal] });
  assert.deepEqual(stats.members.map(m => m.netPaise), [900, -450, -450]);
});

test("empty trip has zero average, no outstanding balances and no payment suggestions", () => {
  const stats = tripStats(group);
  assert.equal(stats.memberCount, 3);
  assert.equal(stats.expenseCount, 0);
  assert.equal(stats.averageExpensePaise, 0);
  assert.equal(stats.outstandingPaise, 0);
  assert.deepEqual(stats.suggestions, []);
});

test("smart settle pairs exact balances before splitting the remaining payments", () => {
  const amounts = [800, 500, 200, -700, -500, -300];
  const members = amounts.map((_, i) => ({ id: String(i), name: String(i), isSelf: i === 0 }));
  const trip: TripDetail = { ...group, members, expenses: [], settlements: [] };
  // Three people paid the bill, and the other three consumed it.
  for (const [i, splits] of [[[3, 700], [5, 100]], [[4, 500]], [[5, 200]]].entries()) {
    const inputs = splits.map(([id, value]) => ({ memberId: String(id), value }));
    trip.expenses.push({
      id: String(i), title: "Dinner", occurredAt: "2026-12-22", category: "Food",
      paidByMemberId: String(i), amountPaise: amounts[i], splitMode: "exact",
      splits: allocateTripSplits(amounts[i], "exact", inputs),
    });
  }
  const plan = tripStats(trip).suggestions;
  assert.equal(plan.length, 4);
  assert.ok(plan.some(p => p.fromMemberId === "4" && p.toMemberId === "1" && p.amountPaise === 500));
  trip.settlements = plan.map((p, i) => ({ ...p, id: String(i), occurredAt: "2026-12-23", note: "" }));
  assert.deepEqual(tripStats(trip).members.map(m => m.netPaise), amounts.map(() => 0));
});
