import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import Module from "node:module";
import { beforeEach, test } from "node:test";
import type { StoredTrip } from "../src/server/trip-store";

// The real invitation and revision checks run for independent fixture sessions.
// Only authentication and Supabase's settings-table transport are replaced.
const actor = new AsyncLocalStorage<string>();
const owner = randomUUID(), guest = randomUUID(), other = randomUUID();
const tripId = randomUUID(), self = randomUUID(), seat = randomUUID(), extra = randomUUID();
const tripKey = `trip:${owner}:${tripId}`;
const rows = new Map<string, string>();
const runAs = <T>(id: string, action: () => T) => actor.run(id, action);
type Row = { key: string; value: string };

function stub(path: string, exports: object) {
  const id = require.resolve(path);
  const module = new Module(id);
  module.exports = exports;
  module.loaded = true;
  require.cache[id] = module;
}

class SettingsQuery {
  private filters: ((row: Row) => boolean)[] = [];
  private next?: string;
  private max = Infinity;
  select() { return this; }
  order() { return this; }
  limit(max: number) { this.max = max; return this; }
  eq(key: keyof Row, value: string) { this.filters.push(row => row[key] === value); return this; }
  like(key: keyof Row, pattern: string) {
    assert.ok(pattern.endsWith("%"));
    this.filters.push(row => row[key].startsWith(pattern.slice(0, -1)));
    return this;
  }
  gt(key: keyof Row, value: string) { this.filters.push(row => row[key] > value); return this; }
  update({ value }: Pick<Row, "value">) { this.next = value; return this; }
  insert(row: Row) {
    if (rows.has(row.key)) return { error: { code: "23505" } };
    return this.upsert(row);
  }
  upsert({ key, value }: Row) { rows.set(key, value); return { error: null }; }
  private matches() {
    return [...rows].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => ({ key, value }))
      .filter(row => this.filters.every(matches => matches(row))).slice(0, this.max);
  }
  maybeSingle() {
    const row = this.matches()[0];
    if (row && this.next !== undefined) rows.set(row.key, this.next);
    return Promise.resolve({ data: row ?? null, error: null });
  }
  then(resolve: (value: {data: Row[]; error: null}) => void) {
    resolve({ data: this.matches(), error: null });
  }
}

let emailConfirmed = true;
let accountCreatedAt = new Date(0).toISOString();
stub("server-only", {});
stub("../src/lib/auth", { requireUserId: async () => actor.getStore() });
stub("../src/lib/supabase/admin", { createSupabaseAdminClient: () => ({
  from(table: string) { assert.equal(table, "settings"); return new SettingsQuery(); },
}) });
stub("../src/lib/supabase/server", { createSupabaseServerClient: () => ({ auth: {
  getUser: async () => ({ data: { user: { id: actor.getStore(), email: actor.getStore() + "@example.com",
    email_confirmed_at: emailConfirmed ? new Date().toISOString() : null, created_at: accountCreatedAt } }, error: null }),
} }) });
const sharing: typeof import("../src/server/trip-sharing") = require("../src/server/trip-sharing");
const trips: typeof import("../src/server/trips") = require("../src/server/trips");

const issue = (memberId: string = seat, email?: string) =>
  runAs(owner, () => sharing.issueTripInvite(tripId, { memberId, email }));
const accept = (id: string, token: string) => runAs(id, () => sharing.acceptTripInvite({ token }));
const change = (access: "restore" | "remove") =>
  runAs(owner, () => sharing.changeTripMemberAccess(tripId, { memberId: seat, access }));
const raw = () => JSON.parse(rows.get(tripKey)!.slice(37)) as StoredTrip;

beforeEach(() => {
  rows.clear();
  emailConfirmed = true;
  accountCreatedAt = new Date(0).toISOString();
  rows.set(tripKey, randomUUID() + ":" + JSON.stringify({
    trip: { id: tripId, name: "Hills", destination: "", startDate: null, endDate: null },
    members: [{ id: self, name: "You", isSelf: true }, { id: seat, name: "Jai", isSelf: false },
      { id: extra, name: "Diya", isSelf: false }],
    expenses: [], settlements: [], memberAccounts: {}, createdAt: "2026-12-01T12:00:00Z", initialMemberCount: 3,
  } satisfies StoredTrip));
});

test("preview reveals only invitation details and accepting the same link twice claims one named seat", async () => {
  const { token, expiresAt } = await issue();
  const preview = await runAs(guest, () => sharing.previewTripInvite({ token }));
  assert.deepEqual(preview, { tripName: "Hills", memberName: "Jai", expiresAt });
  assert.equal(raw().memberAccounts?.[seat], undefined);
  assert.ok([...rows.values()].every(row => !row.includes(token.split(".")[1])));
  assert.deepEqual(await accept(guest, token), { id: tripId });
  assert.deepEqual(await accept(guest, token), { id: tripId });
  assert.equal(raw().memberAccounts?.[seat], guest);
  assert.deepEqual(await sharing.listSharedTripOwners(guest), [{ tripId, ownerId: owner }]);
  assert.equal(await sharing.findSharedTripOwner(other, tripId), null);
  await assert.rejects(accept(other, token), { status: 410 });
  await assert.rejects(issue(seat), { status: 409 });
  await assert.rejects(accept(guest, (await issue(extra)).token), { status: 409 });
});

test("payment destinations follow account ownership when a companion joins", async () => {
  const enteredByOwner = { upiId: "jai@bank" };
  const { id } = await runAs(owner, () => trips.addTripMember(tripId, {
    name: "Nia", paymentContact: { upiId: " Jai@Bank " },
  }));
  const read = (user: string) => runAs(user, () => trips.getTrip(tripId));
  const save = (user: string, paymentContact: unknown, previousContact: unknown = {}) =>
    runAs(user, () => trips.updateTripPaymentContact(tripId, id, { paymentContact, previousContact }));
  assert.deepEqual((await read(owner)).members.find(m => m.id === id)?.paymentContact, enteredByOwner);
  const { token } = await issue(id);
  assert.ok(!JSON.stringify(await runAs(guest, () => sharing.previewTripInvite({ token }))).includes("jai@bank"));
  await accept(guest, token);
  assert.equal((await read(owner)).members.find(m => m.id === id)?.paymentContact, undefined);
  await assert.rejects(save(owner, { phone: "9123456789" }), { status: 403 });
  await assert.rejects(save(other, { phone: "9123456789" }), { status: 404 });
  await assert.rejects(save(guest, { phone: "1-555-44" }), /Indian mobile/);
  await assert.rejects(save(guest, { upiId: "person@bank?am=100" }), /UPI ID/);
  const contact = { upiId: "nia@bank", phone: "9876543210" };
  await save(guest, { upiId: "nia@bank", phone: "+91 98765-43210" });
  assert.deepEqual((await read(owner)).members.find(m => m.id === id)?.paymentContact, contact);
  assert.ok(!JSON.stringify(await runAs(owner, () => trips.listTrips())).includes("9876543210"));
  assert.ok(!JSON.stringify(await runAs(guest, () => trips.listTripSummaries())).includes("nia@bank"));
  await assert.rejects(save(guest, { upiId: "other@bank" }), { status: 409 });
  await runAs(owner, () => sharing.changeTripMemberAccess(tripId, { memberId: id, access: "remove" }));
  assert.equal((await read(owner)).members.find(m => m.id === id)?.paymentContact, undefined);
  await assert.rejects(save(guest, {}, contact), { status: 404 });
  await runAs(owner, () => sharing.changeTripMemberAccess(tripId, { memberId: id, access: "restore" }));
  await save(guest, {}, contact);
  assert.equal((await read(owner)).members.find(m => m.id === id)?.paymentContact, undefined);
});

test("rotation, revocation, expiration, malformed links and non-owner management are rejected", async () => {
  const original = await issue();
  const second = await issue();
  await assert.rejects(accept(guest, original.token), { status: 410 });
  await runAs(owner, () => sharing.revokeTripInvite(tripId, { memberId: seat }));
  await assert.rejects(accept(guest, second.token), { status: 410 });
  const expired = await issue();
  const trip = raw();
  trip.invitations![seat].expiresAt = new Date(0).toISOString();
  rows.set(tripKey, randomUUID() + ":" + JSON.stringify(trip));
  await assert.rejects(accept(guest, expired.token), { status: 410 });
  await assert.rejects(accept(guest, "bad link"), { status: 410 });
  await assert.rejects(runAs(other, () => sharing.issueTripInvite(tripId, { memberId: seat })), { status: 404 });
  await assert.rejects(issue(self), { status: 409 });
  await assert.rejects(issue(randomUUID()), { status: 404 });
});

test("email restriction checks the authenticated account before preview and accept", async () => {
  const { token } = await issue(seat, guest.toUpperCase() + "@EXAMPLE.COM");
  await assert.rejects(runAs(other, () => sharing.previewTripInvite({ token })), { status: 403 });
  await assert.rejects(accept(other, token), { status: 403 });
  emailConfirmed = false;
  await assert.rejects(accept(guest, token), { status: 403 });
  emailConfirmed = true;
  const issuedAt = raw().invitations![seat].issuedAt!;
  accountCreatedAt = new Date(Date.parse(issuedAt) + 1).toISOString();
  await assert.rejects(accept(guest, token), { status: 403 });
  accountCreatedAt = issuedAt;
  assert.deepEqual(await accept(guest, token), { id: tripId });
  assert.equal(await sharing.findSharedTripOwner(other, tripId), null);
});

test("invitations pause while archived and resume on restore if still valid", async () => {
  const { token } = await issue();
  await runAs(owner, () => trips.archiveTrip(tripId, true));
  await assert.rejects(accept(guest, token), { status: 409 });
  await assert.rejects(runAs(guest, () => sharing.previewTripInvite({ token })), { status: 409 });
  await assert.rejects(issue(), { status: 409 });
  await runAs(owner, () => trips.archiveTrip(tripId, false));
  assert.deepEqual(await accept(guest, token), { id: tripId });
});

test("the chosen successor manages invitations, access and archiving on the original trip", async () => {
  const invitation = await issue();
  await accept(guest, invitation.token);
  await runAs(owner, () => trips.departTripMember(tripId, self, seat));

  const blocked = (action: () => Promise<unknown>) =>
    assert.rejects(runAs(owner, action), (error: { status?: number }) => error.status === 403 || error.status === 404);
  await blocked(() => sharing.issueTripInvite(tripId, { memberId: extra }));
  await blocked(() => sharing.revokeTripInvite(tripId, { memberId: extra }));
  await blocked(() => sharing.changeTripMemberAccess(tripId, { memberId: seat, access: "remove" }));
  await blocked(() => trips.archiveTrip(tripId, true));
  assert.equal((await runAs(guest, () => trips.getTrip(tripId))).role, "owner");
  assert.ok(rows.has(tripKey));

  const inviteCompanion = () => runAs(guest, () => sharing.issueTripInvite(tripId, { memberId: extra }));
  const first = await inviteCompanion();
  await runAs(guest, () => sharing.revokeTripInvite(tripId, { memberId: extra }));
  await assert.rejects(accept(other, first.token), { status: 410 });
  const next = await inviteCompanion();
  await runAs(guest, () => trips.archiveTrip(tripId, true));
  await assert.rejects(accept(other, next.token), { status: 409 });
  await runAs(guest, () => trips.archiveTrip(tripId, false));
  await accept(other, next.token);
  await runAs(guest, () => sharing.changeTripMemberAccess(tripId, { memberId: extra, access: "remove" }));
  await assert.rejects(runAs(other, () => trips.getTrip(tripId)), { status: 404 });
  await runAs(guest, () => sharing.changeTripMemberAccess(tripId, { memberId: extra, access: "restore" }));
  assert.equal((await runAs(other, () => trips.getTrip(tripId))).role, "member");
});

test("racing claims grant exactly one account access; stale discovery hints grant none", async () => {
  const { token } = await issue();
  const attempts = await Promise.allSettled([accept(guest, token), accept(other, token)]);
  assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
  const winner = raw().memberAccounts![seat];
  const loser = winner === guest ? other : guest;
  assert.equal((await runAs(winner, () => trips.getTrip(tripId))).members.find(m => m.isSelf)?.id, seat);
  await assert.rejects(runAs(loser, () => trips.getTrip(tripId)), { status: 404 });
  assert.deepEqual(await runAs(loser, trips.listTripSummaries), []);
});

test("the organizer can suspend and restore only the original joined account", async () => {
  const { token } = await issue();
  await accept(guest, token);
  await assert.rejects(runAs(guest, () => sharing.changeTripMemberAccess(tripId, {
    access: "remove", memberId: seat,
  })), { status: 404 });
  assert.deepEqual(await change("remove"), { access: "removed" });
  assert.deepEqual(await runAs(guest, trips.listTripSummaries), []);
  await assert.rejects(runAs(guest, () => trips.getTrip(tripId)), { status: 404 });
  await assert.rejects(accept(guest, token), { status: 410 });
  await assert.rejects(issue(), { status: 409 });
  assert.deepEqual(await change("restore"), { access: "restored" });
  assert.equal((await runAs(guest, trips.listTripSummaries)).length, 1);
  await assert.rejects(accept(other, token), { status: 410 });
});

test("removing an invited companion retires the seat and its unused link", async () => {
  const { token } = await issue();
  await runAs(owner, () => trips.departTripMember(tripId, seat));
  await assert.rejects(runAs(guest, () => sharing.previewTripInvite({ token })));
  await assert.rejects(accept(guest, token));
  await assert.rejects(issue(seat));
  assert.deepEqual(await runAs(guest, trips.listTripSummaries), []);
  assert.ok((await runAs(owner, () => trips.getTrip(tripId))).members.find(m => m.id === seat)?.departedAt);
});

test("a departed account can rejoin through a new seat while earlier links and payment details stay retired", async () => {
  const oldLink = await issue();
  const otherSeatLink = await issue(extra);
  await accept(guest, oldLink.token);
  await runAs(guest, () => trips.updateTripPaymentContact(tripId, seat, {
    paymentContact: { upiId: "jai@bank" }, previousContact: {},
  }));
  await runAs(guest, () => trips.departTripMember(tripId, seat));
  await assert.rejects(accept(guest, oldLink.token));
  await assert.rejects(accept(guest, otherSeatLink.token));
  await accept(other, otherSeatLink.token);
  assert.equal((await runAs(other, () => trips.getTrip(tripId))).members.find(m => m.isSelf)?.id, extra);
  await assert.rejects(change("restore"));
  await assert.rejects(runAs(owner, () => trips.updateTripPaymentContact(tripId, seat, {
    paymentContact: { upiId: "different@bank" }, previousContact: {},
  })));
  assert.equal((await runAs(owner, () => trips.getTrip(tripId))).members.find(m => m.id === seat)?.paymentContact, undefined);

  const { id: fresh } = await runAs(owner, () => trips.addTripMember(tripId, { name: "Jai" }));
  assert.notEqual(fresh, seat);
  await accept(guest, (await issue(fresh)).token);
  const detail = await runAs(guest, () => trips.getTrip(tripId));
  assert.equal(detail.members.filter(m => m.isSelf).length, 1);
  assert.equal(detail.members.find(m => m.isSelf)?.id, fresh);
  assert.ok(detail.members.find(m => m.id === seat)?.departedAt);
  assert.ok(!JSON.stringify(detail).includes("jai@bank"));
  await assert.rejects(accept(guest, oldLink.token));
});
