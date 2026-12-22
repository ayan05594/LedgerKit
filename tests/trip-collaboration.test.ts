import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Module from "node:module";
import { beforeEach, test } from "node:test";
import type { StoredTrip } from "../src/server/trip-store";
import type { ExpenseInput } from "../src/server/mutations";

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

class SettingsQuery {
  private key?: string;
  private after = "";
  private prefix = "";
  private revision?: string;
  private replacement?: string;
  select() { return this; }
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
    assert.equal(table, "settings"); return new SettingsQuery();
  } }),
});
stub("../src/server/trip-sharing", {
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
    charges.set(id, { actor, input }); return id;
  },
});

const trips: typeof import("../src/server/trips") = require("../src/server/trips");
const store: typeof import("../src/server/trip-store") = require("../src/server/trip-store");
const createdWith = randomUUID();
const initialTrip = { name: "Coastal weekend", requestId: createdWith, memberNames: ["Mira", "Sam"] };

beforeEach(async () => {
  rows.clear(); hints.clear(); charges.clear(); beforeUpdate = undefined; actor = owner;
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
