import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Module from "node:module";
import { beforeEach, test } from "node:test";
import type { ExpenseInput } from "../src/server/mutations";

// This file runs in its own tsx process. Exercise the production service with
// only its session, settings store and personal ledger replaced.
function stub(path: string, exports: object) {
  const file = require.resolve(path);
  const module = new Module(file);
  module.exports = exports;
  module.loaded = true;
  require.cache[file] = module;
}

const userId = randomUUID();
const tripId = randomUUID();
const settingsKey = `trip:${userId}:${tripId}`;
let stored: string;
const charges = new Map<string, ExpenseInput>();
let loseResponse: boolean;
let writeCalls: number;

class SettingsQuery {
  private next?: string;
  private revision?: string;
  select() { return this; }
  eq(column: string, key: string) {
    assert.deepEqual([column, key], ["key", settingsKey]);
    return this;
  }
  like(column: string, pattern: string) {
    assert.equal(column, "value");
    this.revision = pattern.slice(0, -1);
    return this;
  }
  update({ value }: { value: string }) { this.next = value; return this; }
  maybeSingle() {
    if (this.next === undefined) return { data: { value: stored }, error: null };
    if (!this.revision || !stored.startsWith(this.revision)) return { data: null, error: null };
    stored = this.next;
    return { data: { key: settingsKey }, error: null };
  }
}

stub("server-only", {});
stub("../src/lib/auth", { requireUserId: async () => userId });
stub("../src/lib/supabase/admin", {
  createSupabaseAdminClient: () => ({
    from(table: string) { assert.equal(table, "settings"); return new SettingsQuery(); },
  }),
});
stub("../src/server/mutations", {
  validateExpensePayment: async () => {},
  async createExpense(input: ExpenseInput, id: string) {
    writeCalls++;
    if (charges.has(id)) assert.deepEqual(input, charges.get(id));
    charges.set(id, input);
    if (loseResponse) { loseResponse = false; throw new Error("Response lost after insert"); }
    return id;
  },
});
const { recordTripEntry, linkTripExpense, getTrip }: typeof import("../src/server/trips") =
  require("../src/server/trips");

const expense = {
  title: "Dinner", amountPaise: 12000, occurredAt: "2026-12-22", category: "Dining",
  paidByMemberId: "self", splitMode: "equal",
  splits: [{ memberId: "self", value: 1 }, { memberId: "friend", value: 1 }],
};
const payment = { accountId: "bank", categorySlug: "dining" };

beforeEach(() => {
  stored = randomUUID() + ":" + JSON.stringify({
    trip: { id: tripId, name: "Weekend away" },
    members: [{ id: "self", name: "You", isSelf: true }, { id: "friend", name: "Bo", isSelf: false }],
    expenses: [], settlements: [],
  });
  charges.clear();
  loseResponse = false;
  writeCalls = 0;
});

test("a lost ledger response leaves one recoverable charge for the full bill", async () => {
  const requestId = randomUUID();
  const draft = { ...expense, payment, requestId };
  loseResponse = true;
  assert.deepEqual(await recordTripEntry(tripId, "expense", draft), { id: requestId, filingPending: true });
  const [pending] = (await getTrip(tripId)).expenses;
  assert.deepEqual(pending.payment, payment);
  assert.equal(pending.expenseId, undefined);

  const result = await linkTripExpense(tripId, requestId, {});
  assert.ok(result.expenseId);
  assert.equal(charges.get(result.expenseId)?.amountPaise, 12000);
  assert.deepEqual(await recordTripEntry(tripId, "expense", draft), result);
  assert.deepEqual(await linkTripExpense(tripId, requestId, {}), result);
  assert.equal(charges.size, 1);
  assert.equal(writeCalls, 2);
  const entries = (await getTrip(tripId)).expenses;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].expenseId, result.expenseId);
  assert.deepEqual(entries[0].splits.map(s => s.amountPaise), [6000, 6000]);
});

test("companion-paid entries cannot be charged to the owner at creation or later", async () => {
  const requestId = randomUUID();
  const draft = { ...expense, requestId, paidByMemberId: "friend" };
  await assert.rejects(recordTripEntry(tripId, "expense", { ...draft, payment }), /companion/i);
  await recordTripEntry(tripId, "expense", draft);
  await assert.rejects(linkTripExpense(tripId, requestId, { payment }), /only expenses you paid/i);
  assert.equal((await getTrip(tripId)).expenses.length, 1);
  assert.equal(writeCalls, 0);
});

test("trip filing preserves the funding source, payment app and channel of each purchase", async () => {
  const sources = [
    { accountId: "bank", channel: "upi", paymentAppSlug: null },
    { accountId: "bank", channel: "upi", paymentAppSlug: "phonepe" },
    { instrumentId: "rupay-credit", channel: "upi", paymentAppSlug: "gpay" },
    { instrumentId: "credit", channel: "online", paymentAppSlug: "card-online" },
    { instrumentId: "credit", channel: "offline", paymentAppSlug: "card-pos" },
    { accountId: "bank", channel: "online", paymentAppSlug: "netbanking" },
    { accountId: "bank", channel: "online", paymentAppSlug: "autopay" },
    { accountId: "cash", channel: "offline", paymentAppSlug: "cash" },
    { accountId: "wallet", channel: "online", paymentAppSlug: "amazon-pay" },
  ] as const;
  for (const source of sources) {
    const payment = { ...source, categorySlug: "hotels" };
    const draft = { ...expense, category: "Stay", requestId: randomUUID(), payment };
    const filed = await recordTripEntry(tripId, "expense", draft);
    assert.ok("expenseId" in filed && filed.expenseId);
    const charge = charges.get(filed.expenseId)!;
    assert.equal(charge.amountPaise, expense.amountPaise);
    assert.equal(charge.accountId, "accountId" in source ? source.accountId : undefined);
    assert.equal(charge.instrumentId, "instrumentId" in source ? source.instrumentId : undefined);
    assert.equal(charge.categorySlug, payment.categorySlug);
    assert.equal(charge.channel, source.channel);
    assert.equal(charge.paymentAppSlug, source.paymentAppSlug);
    assert.deepEqual(await recordTripEntry(tripId, "expense", draft), filed);
  }
  assert.equal(charges.size, sources.length);
  assert.equal(writeCalls, sources.length);
});

test("an app cannot replace a funding source or charge two sources", async () => {
  const payment = { channel: "upi", paymentAppSlug: "phonepe", categorySlug: "dining" };
  for (const sources of [{}, { accountId: "bank", instrumentId: "card" }]) {
    await assert.rejects(recordTripEntry(tripId, "expense", {
      ...expense, requestId: randomUUID(), payment: { ...payment, ...sources },
    }), /one account or card/i);
  }
  assert.deepEqual((await getTrip(tripId)).expenses, []);
  assert.equal(writeCalls, 0);
});
