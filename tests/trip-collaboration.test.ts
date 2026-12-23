import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Module from "node:module";
import { beforeEach, test } from "node:test";
import type { StoredTrip } from "../src/server/trip-store";
import type { ExpenseInput } from "../src/server/mutations";
import { personalTripExpenses } from "../src/lib/trip-personal-expenses";

// Run production access checks and compare-and-swap updates with two sessions
// and a local settings store. No credentials or network access are used.
function stub(path: string, exports: object) {
  const file = require.resolve(path);
  const module = new Module(file);
  module.exports = exports;
  module.loaded = true;
  require.cache[file] = module;
}

const owner = randomUUID(), guest = randomUUID(), stranger = randomUUID();
const rows = new Map<string, string>();
const hints = new Map<string, string>();
const charges = new Map<string, { actor: string; input: ExpenseInput }>();
let actor: string, tripId: string, organizerSeat: string, guestSeat: string, otherSeat: string;
let beforeUpdate: (() => void) | undefined;
let loseChargeResponse: boolean;

class SettingsQuery {
  private key?: string;
  private after = "";
  private prefix = "";
  private revision?: string;
  private replacement?: string;
  select() { return this; }
  in(column: string, keys: string[]) {
    assert.equal(column, "key");
    return { data: [...rows].filter(([key]) => keys.includes(key)).map(([, value]) => ({ value })), error: null };
  }
  eq(_column: string, key: string) { this.key = key; return this; }
  gt(_column: string, key: string) { this.after = key; return this; }
  order() { return this; }
  like(column: string, value: string) {
    if (column === "key") this.prefix = value.slice(0, -1);
    else this.revision = value.slice(0, -1);
    return this;
  }
  limit(limit: number) {
    const data = [...rows.entries()].sort(([a], [b]) => a.localeCompare(b))
      .filter(([key]) => key.startsWith(this.prefix) && key > this.after)
      .slice(0, limit).map(([key, value]) => ({ key, value }));
    return { data, error: null };
  }
  insert({ key, value }: { key: string; value: string }) {
    if (rows.has(key)) return { error: { code: "23505" } };
    rows.set(key, value);
    return { error: null };
  }
  update({ value }: { value: string }) { this.replacement = value; return this; }
  maybeSingle() {
    if (this.replacement !== undefined) {
      const interrupt = beforeUpdate;
      beforeUpdate = undefined;
      interrupt?.();
    }
    const value = rows.get(this.key!);
    if (!value) return { data: null, error: null };
    if (this.replacement === undefined) return { data: { value }, error: null };
    if (!this.revision || !value.startsWith(this.revision)) return { data: null, error: null };
    rows.set(this.key!, this.replacement);
    return { data: { key: this.key }, error: null };
  }
}

stub("server-only", {});
stub("../src/lib/auth", { requireUserId: async () => actor });
stub("../src/lib/supabase/admin", {
  createSupabaseAdminClient: () => ({ from: (table: string) => {
    if (table === "accounts") {
      const filters: Record<string, unknown> = {};
      return {
        select() { return this; },
        eq(column: string, val: unknown) { filters[column] = val; return this; },
        maybeSingle() {
          const ownAccount = filters.user_id === actor && filters.id === "bank-" + actor && filters.archived === false;
          return { data: ownAccount ? { id: filters.id } : null, error: null };
        },
      };
    }
    assert.equal(table, "settings"); return new SettingsQuery();
  } }),
});
stub("../src/server/trip-discovery", {
  findSharedTripOwner: async (userId: string, id: string) => hints.get(`${userId}:${id}`) ?? null,
  listSharedTripOwners: async (userId: string) => [...hints].filter(([key]) => key.startsWith(userId + ":"))
    .map(([key, ownerId]) => ({ tripId: key.split(":")[1], ownerId })),
});
stub("../src/server/mutations", {
  validateExpensePayment: async (userId: string, input: ExpenseInput) => {
    if (input.accountId !== `bank-${userId}`) throw new Error("Unowned account");
  },
  createExpense: async (input: ExpenseInput, id: string) => {
    assert.equal(input.accountId, "bank-" + actor);
    assert.ok(id.startsWith("trip:" + actor + ":"));
    charges.set(id, { actor, input });
    if (loseChargeResponse) { loseChargeResponse = false; throw new Error("Connection lost after filing"); }
    return id;
  },
});

const trips: typeof import("../src/server/trips") = require("../src/server/trips");
const store: typeof import("../src/server/trip-store") = require("../src/server/trip-store");
const createdWith = randomUUID();
const initialTrip = { name: "Coastal weekend", requestId: createdWith, memberNames: ["Mira", "Sam"] };

beforeEach(async () => {
  rows.clear(); hints.clear(); charges.clear(); beforeUpdate = undefined; loseChargeResponse = false; actor = owner;
  tripId = (await trips.createTrip(initialTrip)).id;
  const trip = await trips.getTrip(tripId);
  [organizerSeat, guestSeat, otherSeat] = trip.members.map(m => m.id);
  hints.set(`${guest}:${tripId}`, owner);
  await store.changeOwnedTrip(owner, tripId, (stored: StoredTrip) => {
    stored.memberAccounts = { [guestSeat]: guest };
    stored.invitations = { [otherSeat]: { digest: "private-invite-digest", expiresAt: "2099-12-01T00:00:00Z", email: "private-target@example.org" } };
    return true;
  });
});

function expense(payer: string, userId: string) {
  return {
    requestId: randomUUID(), title: "Train", amountPaise: 30000, occurredAt: "2026-12-15",
    category: "Transport", paidByMemberId: payer, splitMode: "equal",
    splits: [organizerSeat, guestSeat, otherSeat].map(memberId => ({ memberId, value: 1 })),
    payment: { accountId: "bank-" + userId, categorySlug: "transport", merchantName: "Private payment detail" },
  };
}

test("organizer sets direct or simplified repayment routes; direct intermediary must settle before leaving", async () => {
  const bill = (payer: string, participant: string) => ({
    ...expense(payer, owner), splits: [{ memberId: participant, value: 1 }], amountPaise: 15001,
    payment: payer === organizerSeat ? expense(payer, owner).payment : undefined,
  });
  await trips.recordTripEntry(tripId, "expense", bill(organizerSeat, guestSeat));
  await trips.recordTripEntry(tripId, "expense", bill(guestSeat, otherSeat));
  await trips.setTripSimplifyDebts(tripId, false);
  assert.equal((await trips.createTrip(initialTrip)).id, tripId);
  actor = guest;
  assert.equal((await trips.getTrip(tripId)).trip.simplifyDebts, false);
  const [middleMember] = await trips.listTripSummaries();
  assert.equal(middleMember.selfNetPaise, 0);
  assert.equal(middleMember.selfToPayPaise, 15001);
  assert.equal(middleMember.selfToReceivePaise, 15001);
  await assert.rejects(trips.setTripSimplifyDebts(tripId, true), { status: 403 });
  await assert.rejects(trips.departTripMember(tripId, guestSeat), /settle/i);
  actor = owner;
  const payment = { requestId: randomUUID(), fromMemberId: otherSeat, toMemberId: organizerSeat,
    occurredAt: "2026-12-23", amountPaise: 15000, note: "" };
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", payment), /outstanding/i);
  await trips.setTripSimplifyDebts(tripId, true);
  await trips.recordTripEntry(tripId, "settlement", payment);
  await trips.setTripSimplifyDebts(tripId, false);
  await trips.recordTripEntry(tripId, "settlement", payment);
  const direct = { ...payment, requestId: randomUUID(), toMemberId: guestSeat, amountPaise: 2 };
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", direct), /outstanding/i);
  await trips.recordTripEntry(tripId, "settlement", { ...direct, amountPaise: 1 });
  await trips.recordTripEntry(tripId, "settlement", { ...payment, requestId: randomUUID(), fromMemberId: guestSeat, amountPaise: 1 });
  assert.equal((await trips.getTrip(tripId)).settlements.length, 3);
  await trips.departTripMember(tripId, guestSeat);
  await trips.archiveTrip(tripId, true);
  await assert.rejects(trips.setTripSimplifyDebts(tripId, true), /restore/i);
});

test("archiving preserves shared history, pauses edits and can only be reversed by the organizer", async () => {
  const draft = expense(organizerSeat, owner);
  await trips.recordTripEntry(tripId, "expense", draft);
  actor = guest;
  await assert.rejects(trips.archiveTrip(tripId, true), /not found/i);
  actor = owner;
  await trips.archiveTrip(tripId, true);
  const archived = await trips.getTrip(tripId);
  assert.ok(archived.trip.archivedAt);
  await trips.archiveTrip(tripId, true);
  assert.equal((await trips.getTrip(tripId)).trip.archivedAt, archived.trip.archivedAt);
  assert.equal((await trips.createTrip(initialTrip)).id, tripId);
  assert.equal(charges.size, 1);
  actor = guest;
  const [summary] = await trips.listTripSummaries();
  assert.equal(summary.trip.archivedAt, archived.trip.archivedAt);
  assert.equal(summary.totalSpentPaise, draft.amountPaise);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest)), /restore/i);
  await assert.rejects(trips.archiveTrip(tripId, false), /not found/i);
  assert.equal(charges.size, 1);
  actor = owner;
  await trips.archiveTrip(tripId, false);
  actor = guest;
  assert.equal((await trips.getTrip(tripId)).trip.archivedAt, undefined);
  await trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest));
  assert.equal(charges.size, 2);
});

test("members see their own share and personal charges in one shared ledger", async () => {
  const ownerDraft = expense(organizerSeat, owner);
  const ownerResult = await trips.recordTripEntry(tripId, "expense", ownerDraft);
  assert.ok("expenseId" in ownerResult && ownerResult.expenseId);
  actor = guest;
  // Discovery and direct reads must both use the viewer's seat and strip every private field.
  const [detail] = await trips.listTrips();
  assert.deepEqual(await trips.getTrip(tripId), detail);
  assert.equal(detail.role, "member");
  assert.equal(detail.members.find(m => m.isSelf)?.id, guestSeat);
  assert.equal(detail.members.find(m => m.id === organizerSeat)?.name, "Trip organizer");
  assert.doesNotMatch(JSON.stringify(detail), /private-target|private-invite|memberAccounts|inviteExpiresAt|Private payment detail|bank-|expenseId/);
  const [summary] = await trips.listTripSummaries();
  assert.equal(summary.selfSharePaise, 10000);
  assert.equal(summary.selfNetPaise, -10000);
  assert.equal(summary.shared, true);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", ownerDraft), /companion/i);
  await assert.rejects(trips.linkTripExpense(tripId, ownerDraft.requestId, {}), /only expenses you paid/i);
  const draft = expense(guestSeat, guest);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", { ...draft, payment: ownerDraft.payment }), /Unowned/);
  const result = await trips.recordTripEntry(tripId, "expense", draft);
  assert.deepEqual(await trips.recordTripEntry(tripId, "expense", draft), result);
  assert.equal(charges.size, 2);
  actor = owner;
  const ownerView = await trips.getTrip(tripId);
  assert.equal(ownerView.expenses[1].expenseId, undefined);
  assert.equal(ownerView.expenses[1].payment, undefined);
  assert.ok(ownerView.members.find(m => m.id === otherSeat)?.inviteExpiresAt);
  assert.equal(ownerView.role, "owner");
});

test("My expenses follows each signed-in member’s paid bills and exact shares, excluding other purchases and settlements", async () => {
  const train = expense(organizerSeat, owner);
  await trips.recordTripEntry(tripId, "expense", train);
  actor = guest;
  const solo = { ...expense(guestSeat, guest), payment: undefined, title: "Postcard", amountPaise: 1234,
    splits: [{ memberId: guestSeat, value: 1 }] };
  await trips.recordTripEntry(tripId, "expense", solo);
  assert.equal(charges.size, 1);
  const covered = { ...solo, title: "Sam’s fare", requestId: randomUUID(), amountPaise: 1001,
    splits: [{ memberId: otherSeat, value: 1 }] };
  await trips.recordTripEntry(tripId, "expense", covered);
  const unrelated = { ...solo, title: "Solo coffee", requestId: randomUUID(), paidByMemberId: otherSeat,
    splitMode: "exact", splits: [{ memberId: otherSeat, value: 1234 }, { memberId: guestSeat, value: 0 }] };
  await trips.recordTripEntry(tripId, "expense", unrelated);
  await trips.recordTripEntry(tripId, "settlement", { requestId: randomUUID(), occurredAt: "2026-12-16",
    fromMemberId: guestSeat, toMemberId: organizerSeat, amountPaise: 100, note: "" });
  const guestView = personalTripExpenses(await trips.getTrip(tripId));
  assert.equal(guestView.self?.id, guestSeat);
  assert.deepEqual(guestView.entries.map(row => [row.expense.title, row.selfPaid, row.sharePaise]), [
    ["Sam’s fare", true, 0], ["Postcard", true, 1234], ["Train", false, 10000],
  ]);
  assert.deepEqual([guestView.paidPaise, guestView.sharePaise, guestView.coveredByOthersPaise], [2235, 11234, 10000]);
  assert.equal(guestView.entries[2].expense.payment, undefined);
  assert.equal(guestView.entries[2].expense.expenseId, undefined);
  actor = owner;
  const ownerView = personalTripExpenses(await trips.getTrip(tripId));
  assert.equal(ownerView.self?.id, organizerSeat);
  assert.deepEqual(ownerView.entries.map(row => row.expense.title), ["Train"]);
  assert.deepEqual([ownerView.paidPaise, ownerView.sharePaise, ownerView.coveredByOthersPaise], [30000, 10000, 0]);
});

test("both member roles can track without a wallet, then file once without exposing their charge to companions", async () => {
  for (const [user, seat, companion] of [[owner, organizerSeat, guest], [guest, guestSeat, owner]]) {
    actor = user;
    const { payment, ...draft } = expense(seat, user);
    await trips.recordTripEntry(tripId, "expense", draft);
    assert.equal((await trips.getTrip(tripId)).expenses.find(item => item.id === draft.requestId)?.expenseId, undefined);
    const count = charges.size;
    const linked = await trips.linkTripExpense(tripId, draft.requestId, { payment });
    assert.deepEqual(await trips.linkTripExpense(tripId, draft.requestId, {}), linked);
    assert.deepEqual(await trips.recordTripEntry(tripId, "expense", draft), { id: draft.requestId });
    assert.equal(charges.size, count + 1);
    assert.equal(charges.get(linked.expenseId)?.input.amountPaise, 30000);
    assert.equal(charges.get(linked.expenseId)?.actor, user);
    actor = companion;
    assert.deepEqual(await trips.recordTripEntry(tripId, "expense", draft), { id: draft.requestId });
    const publicEntry = (await trips.getTrip(tripId)).expenses.find(item => item.id === draft.requestId)!;
    assert.equal(publicEntry.expenseId, undefined);
    assert.equal(publicEntry.payment, undefined);
    await assert.rejects(trips.linkTripExpense(tripId, draft.requestId, {}), /only expenses you paid/i);
    assert.equal(charges.size, count + 1);
  }
});

test("a discovery hint never grants read, write, or member-management permission", async () => {
  actor = stranger;
  hints.set(`${stranger}:${tripId}`, owner);
  assert.deepEqual(await trips.listTripSummaries(), []);
  await assert.rejects(trips.getTrip(tripId), /not found/i);
  await assert.rejects(trips.addTripMember(tripId, { name: "Uninvited" }), /not found/i);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", expense(guestSeat, stranger)), /not found/i);
  actor = guest;
  await assert.rejects(trips.addTripMember(tripId, { name: "Uninvited" }), /organizer/i);
  const privateId = (await trips.createTrip(initialTrip)).id;
  assert.notEqual(privateId, tripId);
  assert.equal((await trips.createTrip(initialTrip)).id, privateId);
  assert.equal((await trips.listTrips()).length, 2);
  await store.changeOwnedTrip(owner, tripId, trip => { trip.suspendedMembers = { [guestSeat]: true }; return true; });
  await assert.rejects(trips.getTrip(tripId), /not found/i);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest)), /not found/i);
  assert.deepEqual((await trips.listTrips()).map(t => t.trip.id), [privateId]);
  actor = owner;
  assert.equal((await trips.listTripSummaries())[0].shared, false);
  assert.equal((await trips.getTrip(tripId)).members.find(m => m.id === guestSeat)?.accessState, "suspended");
  await store.changeOwnedTrip(owner, tripId, trip => { trip.suspendedMembers = {}; return true; });
  actor = guest;
  assert.equal((await trips.getTrip(tripId)).members.find(m => m.isSelf)?.id, guestSeat);
  await store.changeOwnedTrip(owner, tripId, trip => { trip.memberAccounts = {}; return true; });
  await assert.rejects(trips.getTrip(tripId), /not found/i);
  assert.deepEqual((await trips.listTrips()).map(t => t.trip.id), [privateId]);
});

test("members record their own payments and concurrent retries settle the balance once", async () => {
  await trips.recordTripEntry(tripId, "expense", expense(organizerSeat, owner));
  actor = guest;
  const payment = { requestId: randomUUID(), occurredAt: "2026-12-19", amountPaise: 10000, fromMemberId: guestSeat, toMemberId: organizerSeat };
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", { ...payment, fromMemberId: otherSeat }), /you sent or received/);
  await Promise.all([trips.recordTripEntry(tripId, "settlement", payment), trips.recordTripEntry(tripId, "settlement", payment)]);
  assert.equal((await trips.getTrip(tripId)).settlements.length, 1);
  assert.equal((await trips.listTripSummaries())[0].selfNetPaise, 0);
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", { ...payment, requestId: randomUUID() }), /outstanding balance/);
  actor = owner;
  assert.equal((await trips.getTrip(tripId)).settlements.length, 1);
});

test("suspension winning a concurrent edit prevents the pending guest charge", async () => {
  actor = guest;
  beforeUpdate = () => {
    const key = `trip:${owner}:${tripId}`;
    const trip: StoredTrip = JSON.parse(rows.get(key)!.slice(37));
    trip.suspendedMembers = { [guestSeat]: true };
    rows.set(key, randomUUID() + ":" + JSON.stringify(trip));
  };
  await assert.rejects(trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest)), /not found/i);
  assert.equal(charges.size, 0);
  actor = owner;
  assert.equal((await trips.getTrip(tripId)).expenses.length, 0);
});

test("the receiver's account is credited privately and atomically with a settlement, including on retries", async () => {
  actor = guest;
  await trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest));
  const payment = { requestId: randomUUID(), occurredAt: "2026-12-19", amountPaise: 9000,
    fromMemberId: organizerSeat, toMemberId: guestSeat, receivedAccountId: "bank-" + guest };
  actor = owner;
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", payment), /only the recipient/i);
  actor = guest;
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", { ...payment, receivedAccountId: "bank-" + owner }), /own accounts/i);
  await Promise.all([trips.recordTripEntry(tripId, "settlement", payment), trips.recordTripEntry(tripId, "settlement", payment)]);
  assert.equal((await trips.getTrip(tripId)).settlements[0].receivedAccountId, payment.receivedAccountId);
  const receipt = { accountId: payment.receivedAccountId, userId: guest, settlementId: payment.requestId,
    amountPaise: payment.amountPaise, occurredAt: payment.occurredAt };
  assert.deepEqual(await store.listTripBankReceipts(guest), [receipt]);
  actor = owner;
  assert.equal((await trips.getTrip(tripId)).settlements[0].receivedAccountId, undefined);
  assert.deepEqual(await store.listTripBankReceipts(owner), []);
  await store.changeOwnedTrip(owner, tripId, trip => { trip.suspendedMembers = { [guestSeat]: true }; return true; });
  actor = guest;
  await assert.rejects(trips.getTrip(tripId), /not found/i);
  assert.deepEqual(await store.listTripBankReceipts(guest), [receipt]);
});

test("a payment recorded by the sender can later be added to the receiver's account exactly once", async () => {
  await trips.recordTripEntry(tripId, "expense", expense(organizerSeat, owner));
  actor = guest;
  const settlement = await trips.recordTripEntry(tripId, "settlement", { requestId: randomUUID(), amountPaise: 6000,
    occurredAt: "2026-12-20", fromMemberId: guestSeat, toMemberId: organizerSeat });
  assert.deepEqual(await store.listTripBankReceipts(owner), []);
  const input = { receivedAccountId: "bank-" + owner };
  await assert.rejects(trips.creditTripSettlement(tripId, settlement.id, input), /only the recipient/i);
  actor = owner;
  await Promise.all([trips.creditTripSettlement(tripId, settlement.id, input), trips.creditTripSettlement(tripId, settlement.id, input)]);
  assert.equal((await store.listTripBankReceipts(owner)).length, 1);
  assert.equal((await trips.getTrip(tripId)).settlements.length, 1);
  await assert.rejects(trips.creditTripSettlement(tripId, settlement.id, { receivedAccountId: "other" }), /already been credited/i);
});

test("an interrupted settlement cannot credit an account through its discovery index alone", async () => {
  actor = guest;
  await trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest));
  beforeUpdate = () => {
    const key = `trip:${owner}:${tripId}`;
    const trip: StoredTrip = JSON.parse(rows.get(key)!.slice(37));
    trip.trip.archivedAt = new Date().toISOString();
    rows.set(key, randomUUID() + ":" + JSON.stringify(trip));
  };
  await assert.rejects(trips.recordTripEntry(tripId, "settlement", {
    requestId: randomUUID(), occurredAt: "2026-12-19", amountPaise: 10000,
    fromMemberId: organizerSeat, toMemberId: guestSeat, receivedAccountId: "bank-" + guest,
  }), /restore/i);
  assert.deepEqual(await store.listTripBankReceipts(guest), []);
  assert.deepEqual((await trips.getTrip(tripId)).settlements, []);
});

test("an old trip and a retried pre-sharing creation keep their original URL", async () => {
  const raw = await store.readOwnedTrip(owner, tripId);
  const legacy = { ...raw, trip: { ...raw.trip, id: createdWith }, memberAccounts: undefined, invitations: undefined };
  rows.clear();
  await store.insertOwnedTrip(owner, legacy);
  assert.deepEqual(await trips.createTrip(initialTrip), { id: createdWith });
  const [summary] = await trips.listTripSummaries();
  assert.equal(summary.trip.id, createdWith);
  assert.equal(summary.shared, false);
  assert.equal((await trips.getTrip(createdWith)).role, "owner");
});

test("a member may leave once their own last paise is settled even when someone else still owes", async () => {
  const charge = await trips.recordTripEntry(tripId, "expense", expense(organizerSeat, owner));
  const leave = () => trips.departTripMember(tripId, guestSeat);
  await assert.rejects(leave(), { status: 409 });
  actor = guest;
  await assert.rejects(leave(), { status: 409 });
  const pay = (amountPaise: number) => trips.recordTripEntry(tripId, "settlement", {
    requestId: randomUUID(), fromMemberId: guestSeat, toMemberId: organizerSeat, amountPaise, occurredAt: "2026-12-20",
  });
  await pay(9999);
  await assert.rejects(leave(), { status: 409 });
  await pay(1);
  await Promise.all([leave(), leave()]);
  assert.deepEqual(await trips.listTripSummaries(), []);
  await assert.rejects(trips.getTrip(tripId), { status: 404 });
  await assert.rejects(trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest)), { status: 404 });

  actor = owner;
  const history = await trips.getTrip(tripId);
  assert.ok(history.members.find(member => member.id === guestSeat)?.departedAt);
  assert.deepEqual(history.settlements.map(entry => entry.amountPaise), [9999, 1]);
  assert.equal(history.expenses[0].splits.find(split => split.memberId === guestSeat)?.amountPaise, 10000);
  assert.ok("expenseId" in charge && charges.has(charge.expenseId!));
  const [summary] = await trips.listTripSummaries();
  assert.equal(summary.selfNetPaise, 10000);
  assert.equal(summary.totalSpentPaise, 30000);
  assert.equal(summary.memberCount, 2);
  assert.equal(summary.shared, false);

  const staleSplit = expense(organizerSeat, owner);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", staleSplit));
  const currentSplits = staleSplit.splits.filter(split => split.memberId !== guestSeat);
  await assert.rejects(trips.recordTripEntry(tripId, "expense", {
    ...staleSplit, payment: undefined, paidByMemberId: guestSeat, splits: currentSplits,
  }));
  assert.equal(charges.size, 1);
  await trips.recordTripEntry(tripId, "expense", { ...staleSplit, splits: currentSplits });
  assert.equal(charges.size, 2);
});

test("the organizer can remove a settled creditor while their private charges and bank receipts survive", async () => {
  actor = guest;
  const charge = await trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest));
  await assert.rejects(trips.departTripMember(tripId, guestSeat), { status: 409 });
  actor = owner;
  await assert.rejects(trips.departTripMember(tripId, guestSeat), { status: 409 });
  actor = guest;
  for (const fromMemberId of [organizerSeat, otherSeat]) {
    await trips.recordTripEntry(tripId, "settlement", {
      requestId: randomUUID(), fromMemberId, toMemberId: guestSeat, amountPaise: 10000,
      occurredAt: "2026-12-20", receivedAccountId: "bank-" + guest,
    });
  }
  actor = owner;
  await trips.departTripMember(tripId, guestSeat);
  const departedAt = (await trips.getTrip(tripId)).members.find(member => member.id === guestSeat)?.departedAt;
  assert.ok(departedAt);
  await trips.departTripMember(tripId, guestSeat);
  const history = await trips.getTrip(tripId);
  assert.equal(history.members.find(member => member.id === guestSeat)?.departedAt, departedAt);
  assert.equal(history.expenses[0].paidByMemberId, guestSeat);
  assert.doesNotMatch(JSON.stringify(history), /bank-|Private payment detail|receivedAccountId/);
  assert.deepEqual(await store.listTripBankReceipts(owner), []);
  actor = guest;
  assert.ok("expenseId" in charge && charges.get(charge.expenseId!)?.actor === guest);
  assert.deepEqual((await store.listTripBankReceipts(guest)).map(row => row.amountPaise), [10000, 10000]);
  assert.deepEqual(await trips.listTrips(), []);
});

test("an organizer needs a successor, and departures reject unauthorized or archived changes", async () => {
  await assert.rejects(trips.departTripMember(tripId, organizerSeat));
  actor = guest;
  await assert.rejects(trips.departTripMember(tripId, otherSeat));
  actor = stranger;
  hints.set(`${stranger}:${tripId}`, owner);
  await assert.rejects(trips.departTripMember(tripId, guestSeat));
  actor = owner;
  await trips.archiveTrip(tripId, true);
  await assert.rejects(trips.departTripMember(tripId, otherSeat), { status: 409 });
  actor = guest;
  await assert.rejects(trips.departTripMember(tripId, guestSeat), { status: 409 });
  const trip = await trips.getTrip(tripId);
  assert.ok(trip.members.every(member => !member.departedAt));
});

test("a newly committed bill makes a previously settled departure fail on retry", async () => {
  actor = guest;
  beforeUpdate = () => {
    const key = `trip:${owner}:${tripId}`;
    const trip: StoredTrip = JSON.parse(rows.get(key)!.slice(37));
    trip.expenses.push({
      id: randomUUID(), title: "Bus ticket", category: "Transport", occurredAt: "2026-12-20",
      paidByMemberId: otherSeat, amountPaise: 1, splitMode: "equal",
      splits: [{ memberId: guestSeat, value: 1, amountPaise: 1 }],
    });
    rows.set(key, randomUUID() + ":" + JSON.stringify(trip));
  };
  await assert.rejects(trips.departTripMember(tripId, guestSeat), { status: 409 });
  const [summary] = await trips.listTripSummaries();
  assert.equal(summary.selfNetPaise, -1);
  assert.equal(summary.memberCount, 3);
  assert.equal((await trips.getTrip(tripId)).members.find(member => member.isSelf)?.departedAt, undefined);
});

test("a member with a pending personal filing can finish the charge before leaving", async () => {
  actor = guest;
  const draft = { ...expense(guestSeat, guest), splits: [{ memberId: guestSeat, value: 1 }] };
  loseChargeResponse = true;
  const pending = await trips.recordTripEntry(tripId, "expense", draft);
  assert.ok("filingPending" in pending && pending.filingPending);
  assert.equal((await trips.listTripSummaries())[0].selfNetPaise, 0);
  await assert.rejects(trips.departTripMember(tripId, guestSeat), { status: 409 });
  await trips.linkTripExpense(tripId, draft.requestId, {});
  assert.equal(charges.size, 1);
  await trips.departTripMember(tripId, guestSeat);
  assert.deepEqual(await trips.listTripSummaries(), []);
});

test("the departing organizer must settle and select an active, joined successor", async () => {
  const handoff = (target: string) => trips.departTripMember(tripId, organizerSeat, target);
  await assert.rejects(handoff(organizerSeat));
  await assert.rejects(handoff(otherSeat)); // Unlinked companion.
  await assert.rejects(handoff(randomUUID()));
  await store.changeOwnedTrip(owner, tripId, trip => { trip.suspendedMembers = { [guestSeat]: true }; return true; });
  await assert.rejects(handoff(guestSeat));
  await store.changeOwnedTrip(owner, tripId, trip => { trip.suspendedMembers = {}; return true; });
  actor = guest;
  await assert.rejects(handoff(guestSeat));
  await trips.recordTripEntry(tripId, "expense", expense(guestSeat, guest));
  actor = owner;
  await assert.rejects(handoff(guestSeat), { status: 409 });
  assert.equal((await trips.getTrip(tripId)).role, "owner");
  await trips.recordTripEntry(tripId, "settlement", {
    requestId: randomUUID(), fromMemberId: organizerSeat, toMemberId: guestSeat, amountPaise: 10000,
    occurredAt: "2026-12-20",
  });
  await handoff(guestSeat);
  actor = guest;
  const [summary] = await trips.listTripSummaries();
  assert.equal(summary.role, "owner");
  assert.equal(summary.selfNetPaise, 10000);
  const history = await trips.getTrip(tripId);
  assert.equal(history.members.find(m => m.isOrganizer)?.id, guestSeat);
  assert.equal(history.members.find(m => m.isSelf)?.id, guestSeat);
  assert.ok(history.members.find(m => m.id === organizerSeat)?.departedAt);
  assert.equal(history.expenses.length, 1);
  assert.equal(history.settlements[0].fromMemberId, organizerSeat);
  assert.equal(charges.size, 1);
});

test("successive organizer handoffs preserve the trip URL and grant management only to the current organizer", async () => {
  const unrelated = (await trips.createTrip({ name: "Another trip" })).id;
  hints.set(`${stranger}:${tripId}`, owner);
  await store.changeOwnedTrip(owner, tripId, trip => { trip.memberAccounts![otherSeat] = stranger; return true; });
  await trips.departTripMember(tripId, organizerSeat, guestSeat);
  await assert.rejects(trips.getTrip(tripId), { status: 404 });
  assert.deepEqual((await trips.listTripSummaries()).map(trip => trip.trip.id), [unrelated]);
  await assert.rejects(trips.addTripMember(tripId, { name: "Someone" }));
  // A lost response from the first handoff can be acknowledged after the actor loses access.
  await trips.departTripMember(tripId, organizerSeat, guestSeat);
  actor = guest;
  assert.equal((await trips.getTrip(tripId)).role, "owner");
  const companion = await trips.addTripMember(tripId, { name: "Alice" });
  await trips.departTripMember(tripId, guestSeat, otherSeat);
  await assert.rejects(trips.getTrip(tripId), { status: 404 });
  actor = stranger;
  const detail = await trips.getTrip(tripId);
  assert.equal(detail.trip.id, tripId);
  assert.equal(detail.role, "owner");
  assert.equal(detail.members.find(m => m.isOrganizer)?.id, otherSeat);
  assert.equal(detail.members.filter(m => m.departedAt).length, 2);
  await trips.departTripMember(tripId, companion.id);

  // The original organizer is invited back to a fresh seat after the two handoffs.
  const fresh = await trips.addTripMember(tripId, { name: "Returning traveller" });
  await store.changeOwnedTrip(owner, tripId, trip => { trip.memberAccounts![fresh.id] = owner; return true; });
  actor = owner;
  const rejoined = await trips.getTrip(tripId);
  assert.equal(rejoined.role, "member");
  assert.equal(rejoined.members.find(m => m.isSelf)?.id, fresh.id);
  await trips.departTripMember(tripId, organizerSeat, guestSeat);
  assert.equal((await trips.getTrip(tripId)).members.find(m => m.isSelf)?.id, fresh.id);
  assert.equal((await trips.getTrip(tripId)).members.find(m => m.isOrganizer)?.id, otherSeat);
  await assert.rejects(trips.addTripMember(tripId, { name: "Unauthorized" }));
});

test("two concurrent handoffs to different successors acknowledge only the winning choice", async () => {
  hints.set(`${stranger}:${tripId}`, owner);
  await store.changeOwnedTrip(owner, tripId, trip => { trip.memberAccounts![otherSeat] = stranger; return true; });
  const choices = [guestSeat, otherSeat];
  const attempts = await Promise.allSettled(choices.map(id => trips.departTripMember(tripId, organizerSeat, id)));
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
  const winner = choices[attempts.findIndex(result => result.status === "fulfilled")];
  const loser = choices.find(id => id !== winner)!;
  await trips.departTripMember(tripId, organizerSeat, winner);
  await assert.rejects(trips.departTripMember(tripId, organizerSeat, loser), { status: 409 });
  actor = guest;
  assert.equal((await trips.getTrip(tripId)).members.find(m => m.isOrganizer)?.id, winner);
});
