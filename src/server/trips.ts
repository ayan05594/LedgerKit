import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { requireUserId } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { changeOwnedTrip, indexTripForReceipts, insertOwnedTrip, ownedTrips, readOwnedTrip, type StoredTrip } from "./trip-store";
import { assertTripOrganizer, locateTripStorage, memberAccount, organizerSeat, resolveTripOrganizer } from "./trip-access";
import { listSharedTripOwners } from "./trip-discovery";
import { expenseSchema } from "@/lib/validation";
import { tripPaymentContactSchema } from "@/lib/trip-payment-contact";
import { tripLedgerExpenseId } from "@/lib/trip-ledger-link";
import { createExpense, validateExpensePayment } from "@/server/mutations";
import {
  allocateTripSplits, settlementLimit, tripStats,
  type TripDetail, type TripExpense, type TripPayment, type TripSettlement, type TripSummary,
} from "@/lib/trips";

const name = z.string().trim().min(1).max(80);
const memberId = z.string().min(1).max(100);
const amount = z.number().int().positive().max(2147483647);
const requestId = z.uuid().optional();
const tripInput = z.object({
  requestId, name, destination: z.string().trim().max(120).default(""),
  startDate: z.iso.date().nullish(), endDate: z.iso.date().nullish(),
  memberNames: z.array(name).default([]),
});
const memberInput = z.object({ requestId, name, paymentContact: tripPaymentContactSchema.optional() });
const contactUpdate = z.object({ paymentContact: tripPaymentContactSchema, previousContact: tripPaymentContactSchema });
const referenceId = z.string().trim().min(1).max(160).nullish();
const paymentInput = z.object({
  accountId: referenceId, instrumentId: referenceId, categorySlug: z.string().trim().min(1).max(160),
  channel: z.enum(["offline", "online", "upi"]).optional(), paymentAppSlug: referenceId,
  merchantSlug: referenceId, merchantName: z.string().max(120).optional(),
  flags: z.record(z.string(), z.boolean()).optional(), rewardOverridePaise: z.number().int().nonnegative().nullish(),
}).refine(p => Boolean(p.accountId) !== Boolean(p.instrumentId), "Choose one account or card.");
const linkInput = z.object({ payment: paymentInput.optional() });
const expenseInput = z.object({
  requestId, title: z.string().trim().min(1).max(120), category: z.string().trim().min(1).max(160),
  amountPaise: amount, paidByMemberId: memberId, occurredAt: z.iso.date(),
  splitMode: z.enum(["equal", "exact", "percent", "shares"]),
  splits: z.array(z.object({ memberId, value: z.number().int().nonnegative() })).min(1),
  payment: paymentInput.optional(),
});
const settlementInput = z.object({
  receivedAccountId: z.string().trim().min(1).max(160).optional(),
  requestId, fromMemberId: memberId, toMemberId: memberId, amountPaise: amount,
  occurredAt: z.iso.date(), note: z.string().trim().max(400).default(""),
});

function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError(parsed.error.issues[0].message);
  return parsed.data;
}

interface Viewer {
  userId: string;
  ownerId: string;
  role: "owner" | "member";
  selfId: string;
}

function viewerFor(detail: StoredTrip, ownerId: string, actorId: string): Viewer {
  const member = detail.members.find(m => !m.departedAt && memberAccount(detail, ownerId, m) === actorId);
  if (!member || detail.suspendedMembers?.[member.id]) throw new ApiError("Trip not found.", 404);
  const owner = member.id === organizerSeat(detail)?.id;
  return { role: owner ? "owner" : "member", selfId: member.id, userId: actorId, ownerId };
}

function activeContact(trip: StoredTrip, memberId: string, linked: boolean) {
  const record = trip.paymentContacts?.[memberId];
  if (record?.enteredByMember === linked && !trip.suspendedMembers?.[memberId] &&
      (record.contact.upiId || record.contact.phone)) return record.contact;
}

function viewTrip(detail: StoredTrip, viewer: Viewer, includePaymentContacts = false): TripDetail {
  const organizerId = organizerSeat(detail)?.id;
  const members: TripDetail["members"] = detail.members.map(m => {
    if (m.departedAt) return { id: m.id, name: m.isSelf && m.name === "You" ? "Former organizer" : m.name, isSelf: false, departedAt: m.departedAt };
    const isSelf = m.id === viewer.selfId;
    const linked = m.isSelf || Boolean(detail.memberAccounts?.[m.id]);
    const paymentContact = includePaymentContacts ? activeContact(detail, m.id, linked) : undefined;
    const invitation = viewer.role === "owner" && !linked ? detail.invitations?.[m.id] : undefined;
    return {
      id: m.id, name: m.isSelf && !isSelf && m.name === "You" ? "Trip organizer" : m.name,
      isSelf, linked,
      ...(m.id === organizerId && { isOrganizer: true }),
      ...(paymentContact && { paymentContact }),
      ...(linked && viewer.role === "owner" ? { accessState: detail.suspendedMembers?.[m.id] ? "suspended" : "active" } : {}),
      ...(invitation && Date.parse(invitation.expiresAt) > Date.now() ? { inviteExpiresAt: invitation.expiresAt } : {}),
    };
  });
  const expenses = detail.expenses.map(entry => {
    if (entry.paidByMemberId === viewer.selfId) return entry;
    const { payment, expenseId, ...shared } = entry;
    return shared;
  });
  // Return an explicit public shape so invite secrets and account-to-seat mappings stay server-only.
  const myReceipts = new Map(detail.bankReceipts?.filter(r => r.userId === viewer.userId).map(r => [r.settlementId, r.accountId]));
  const settlements = detail.settlements.map(s => {
    const accountId = s.toMemberId === viewer.selfId ? myReceipts.get(s.id) : undefined;
    return accountId ? { ...s, receivedAccountId: accountId } : s;
  });
  return { trip: detail.trip, members, expenses, settlements, role: viewer.role };
}

function isMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export async function getTrip(id: string): Promise<TripDetail> {
  const actorId = await requireUserId();
  const { detail, ownerId } = await locateTripStorage(actorId, id);
  return viewTrip(detail, viewerFor(detail, ownerId, actorId), true);
}

export async function archiveTrip(tripId: string, archived: boolean) {
  const actorId = await requireUserId();
  const ownerId = await resolveTripOrganizer(actorId, tripId);
  await changeOwnedTrip(ownerId, tripId, detail => {
    assertTripOrganizer(detail, ownerId, actorId);
    if (Boolean(detail.trip.archivedAt) === archived) return false;
    detail.trip.archivedAt = archived ? new Date().toISOString() : undefined;
    return true;
  }, true);
  return { id: tripId };
}

export async function setTripSimplifyDebts(tripId: string, enabled: boolean) {
  await changeTrip(tripId, (detail, viewer) => {
    if (viewer.role !== "owner") throw new ApiError("Only the organizer can change how debts are settled.", 403);
    if ((detail.trip.simplifyDebts ?? true) === enabled) return false;
    detail.trip.simplifyDebts = enabled;
    return true;
  });
  return { id: tripId };
}

async function readCollection<T>(project: (detail: TripDetail) => T): Promise<T[]> {
  const actorId = await requireUserId();
  const records = new Map<string, { createdAt: string; item: T }>();
  function add(detail: StoredTrip, ownerId: string) {
    const viewer = viewerFor(detail, ownerId, actorId);
    records.set(detail.trip.id, { createdAt: detail.createdAt, item: project(viewTrip(detail, viewer)) });
  }
  for await (const trip of ownedTrips(actorId)) {
    try { add(trip, actorId); } catch (error) { if (!isMissing(error)) throw error; }
  }
  const indices = await listSharedTripOwners(actorId);
  for (let i = 0; i < indices.length; i += 12) {
    await Promise.all(indices.slice(i, i + 12).map(async ({ ownerId, tripId }) => {
      if (records.has(tripId)) return;
      try {
        add(await readOwnedTrip(ownerId, tripId), ownerId);
      } catch (error) {
        // A discovery index alone never grants access to a canonical trip.
        if (!isMissing(error)) throw error;
      }
    }));
  }
  return [...records.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(row => row.item);
}

export function listTrips(): Promise<TripDetail[]> {
  return readCollection(detail => detail);
}

export function listTripSummaries(): Promise<TripSummary[]> {
  return readCollection(detail => {
    const stats = tripStats(detail);
    const selfId = detail.members.find(member => member.isSelf)?.id;
    const self = stats.members.find(member => member.memberId === selfId);
    const active = detail.members.filter(member => !member.departedAt);
    return {
      trip: detail.trip, role: detail.role, shared: detail.role === "member" || active.filter(m => m.linked && m.accessState !== "suspended").length > 1,
      members: active.slice(0, 3), memberCount: stats.memberCount,
      totalSpentPaise: stats.totalSpentPaise, expenseCount: stats.expenseCount,
      selfSharePaise: self?.sharePaise ?? 0, selfNetPaise: self?.netPaise ?? 0,
      selfToPayPaise: stats.suggestions.reduce((sum, p) => sum + (p.fromMemberId === selfId ? p.amountPaise : 0), 0),
      selfToReceivePaise: stats.suggestions.reduce((sum, p) => sum + (p.toMemberId === selfId ? p.amountPaise : 0), 0),
    };
  });
}

async function changeTrip(tripId: string, change: (trip: StoredTrip, viewer: Viewer) => boolean | Promise<boolean>) {
  const actorId = await requireUserId();
  const { ownerId, detail } = await locateTripStorage(actorId, tripId);
  viewerFor(detail, ownerId, actorId);
  await changeOwnedTrip(ownerId, tripId, detail => change(detail, viewerFor(detail, ownerId, actorId)));
}

function checkNames(names: string[]) {
  if (new Set(names.map((item) => item.toLowerCase())).size !== names.length) {
    throw new ApiError("Use a different name for each trip member.");
  }
}

// Include the creator in idempotent IDs so two accounts cannot create the same
// trip URL using the same client-supplied request ID.
function creationId(userId: string, requestId: string) {
  const bytes = createHash("sha256").update(`${userId}:${requestId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export async function createTrip(input: unknown) {
  const userId = await requireUserId();
  const { requestId, memberNames, name, destination, startDate, endDate } = parse(tripInput, input);
  if (startDate && endDate && startDate > endDate) throw new ApiError("End date must be on or after the start date.");
  const names = ["You", ...memberNames];
  checkNames(names);
  const id = requestId ? creationId(userId, requestId) : randomUUID();
  const members = names.map((name, index) => ({ id: randomUUID(), name, isSelf: index === 0 }));
  const trip = { id, name, destination, startDate: startDate ?? null, endDate: endDate ?? null };
  const detail = {
    trip, members, expenses: [], settlements: [],
    createdAt: new Date().toISOString(), initialMemberCount: names.length,
  };
  function checkReplay(existing: StoredTrip) {
    const { archivedAt, simplifyDebts, ...originalTrip } = existing.trip;
    if (!isDeepStrictEqual(originalTrip, { ...trip, id: existing.trip.id }) || existing.initialMemberCount !== names.length ||
        !isDeepStrictEqual(existing.members.slice(0, names.length).map(m => m.name), names)) {
      throw new ApiError("This request was already used for another trip.", 409);
    }
    return { id: existing.trip.id };
  }
  if (requestId) {
    // Older clients used the request ID itself as the canonical trip ID.
    try {
      return checkReplay(await readOwnedTrip(userId, requestId));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  if (!await insertOwnedTrip(userId, detail)) return checkReplay(await readOwnedTrip(userId, id));
  return { id };
}

export async function addTripMember(tripId: string, input: unknown) {
  const { requestId, name, paymentContact } = parse(memberInput, input);
  const id = requestId ?? randomUUID();
  await changeTrip(tripId, (trip, viewer) => {
    if (viewer.role !== "owner") throw new ApiError("Only the trip organizer can add members.", 403);
    const previous = trip.members.find(m => m.id === id);
    if (previous && previous.name === name) return false;
    if (previous) throw new ApiError("This request was already used for another member.", 409);
    checkNames([...trip.members.filter(m => !m.departedAt).map(m => m.name), name]);
    trip.members.push({ id, name, isSelf: false });
    if (paymentContact?.upiId || paymentContact?.phone) {
      trip.paymentContacts ??= {};
      trip.paymentContacts[id] = { enteredByMember: false, contact: paymentContact };
    }
    return true;
  });
  return { id };
}

export async function updateTripPaymentContact(tripId: string, memberId: string, input: unknown) {
  const { paymentContact, previousContact } = parse(contactUpdate, input);
  await changeTrip(tripId, (trip, viewer) => {
    const member = trip.members.find(m => m.id === memberId);
    if (!member || member.departedAt) throw new ApiError("Member not found.", 404);
    const self = member.id === viewer.selfId;
    const linked = member.isSelf || Boolean(trip.memberAccounts?.[member.id]);
    if (!self && (viewer.role !== "owner" || linked)) {
      throw new ApiError("Only this member can change their payment details.", 403);
    }
    const current = activeContact(trip, memberId, linked) ?? {};
    if (isDeepStrictEqual(current, paymentContact)) return false;
    if (!isDeepStrictEqual(current, previousContact)) {
      throw new ApiError("These payment details have changed. Reopen the form to review them.", 409);
    }
    trip.paymentContacts ??= {};
    trip.paymentContacts[memberId] = { enteredByMember: self, contact: paymentContact };
    return true;
  });
  return { id: memberId };
}

export async function departTripMember(tripId: string, memberId: string, successorMemberId?: string) {
  const actorId = await requireUserId();
  const { ownerId, detail } = await locateTripStorage(actorId, tripId);
  // A former member can acknowledge an already committed departure of their
  // own seat, even if they have since joined a different seat on this trip.
  function ownDeparture(trip: StoredTrip) {
    const seat = trip.members.find(m => m.id === memberId && m.departedAt && memberAccount(trip, ownerId, m) === actorId);
    if (seat && seat.successorMemberId !== successorMemberId) {
      throw new ApiError("This departure was already recorded with a different organizer choice.", 409);
    }
    return !!seat;
  }
  if (ownDeparture(detail)) return { id: memberId };
  viewerFor(detail, ownerId, actorId);
  await changeOwnedTrip(ownerId, tripId, trip => {
    const member = trip.members.find(m => m.id === memberId);
    if (ownDeparture(trip)) return false;
    const viewer = viewerFor(trip, ownerId, actorId);
    if (viewer.role !== "owner" && viewer.selfId !== memberId) {
      throw new ApiError("Only the organizer can remove another member.", 403);
    }
    if (!member) throw new ApiError("Member not found.", 404);
    if (member.departedAt) return false;
    const stats = tripStats(trip);
    if (stats.suggestions.some(p => p.fromMemberId === memberId || p.toMemberId === memberId)) {
      throw new ApiError("Settle this member’s balance before they leave the trip.", 409);
    }
    if (trip.expenses.some(e => e.paidByMemberId === memberId && e.payment && !e.expenseId)) {
      throw new ApiError("Finish filing this member’s pending expense before they leave the trip.", 409);
    }
    if (member.id === organizerSeat(trip)?.id) {
      const successor = trip.members.find(m => m.id === successorMemberId);
      if (!successor || successor.id === member.id || successor.departedAt || trip.suspendedMembers?.[successor.id] ||
          !memberAccount(trip, ownerId, successor)) {
        throw new ApiError("Choose another active, joined member as the new organizer.", 409);
      }
      trip.organizerMemberId = successor.id;
      member.successorMemberId = successor.id;
    } else if (successorMemberId !== undefined) {
      throw new ApiError("Only a departing organizer can transfer the role.", 409);
    }
    // Invitation eligibility uses the committed departure order rather than clock precision.
    member.departureOrder = trip.members.filter(m => m.departedAt).length + 1;
    member.departedAt = new Date().toISOString();
    return true;
  });
  return { id: memberId };
}

function requireMembers(trip: TripDetail, ids: string[]) {
  const members = new Set(trip.members.filter(m => !m.departedAt).map(m => m.id));
  if (ids.some(id => !members.has(id))) throw new ApiError("Choose current members of this trip.");
}

function ledgerInput(entry: TripExpense, payment: TripPayment) {
  return parse(expenseSchema, {
    ...payment, description: entry.title, categorySlug: payment.categorySlug,
    occurredAt: entry.occurredAt, amountPaise: entry.amountPaise, customLabel: entry.title,
  });
}

function findExpense(trip: TripDetail, id: string) {
  const expense = trip.expenses.find(item => item.id === id);
  if (!expense) throw new ApiError("Trip expense not found.", 404);
  return expense;
}

/** The payment is committed to the trip first. Either write can be retried after a lost response. */
async function postPayment(userId: string, tripId: string, entry: TripExpense) {
  if (entry.expenseId) return entry.expenseId;
  if (!entry.payment) throw new ApiError("Choose the account or card you paid with.");
  const expenseId = tripLedgerExpenseId(userId, tripId, entry.id);
  await createExpense(ledgerInput(entry, entry.payment), expenseId);
  await changeTrip(tripId, (trip, viewer) => {
    const saved = findExpense(trip, entry.id);
    if (saved.paidByMemberId !== viewer.selfId) throw new ApiError("Only the payer can file this expense.", 403);
    if (saved.expenseId === expenseId) return false;
    saved.expenseId = expenseId;
    return true;
  });
  return expenseId;
}

export async function linkTripExpense(tripId: string, entryId: string, input: unknown) {
  const userId = await requireUserId();
  const { payment } = parse(linkInput, input);
  let entry: TripExpense | undefined;
  await changeTrip(tripId, async (trip, viewer) => {
    entry = findExpense(trip, entryId);
    if (viewer.selfId !== entry.paidByMemberId) {
      throw new ApiError("Only expenses you paid can be filed in your ledger.");
    }
    if (entry.payment) {
      if (payment && !isDeepStrictEqual(payment, entry.payment)) {
        throw new ApiError("A different payment source is already recorded for this expense.", 409);
      }
      return false;
    }
    if (!payment) throw new ApiError("Choose the account or card you paid with.");
    await validateExpensePayment(userId, ledgerInput(entry, payment));
    entry.payment = payment;
    return true;
  });
  if (!entry) throw new ApiError("Trip expense not found.", 404);
  return { id: entry.id, expenseId: await postPayment(userId, tripId, entry) };
}

async function addBankReceipt(trip: StoredTrip, viewer: Viewer, settlement: TripSettlement, accountId: string) {
  if (settlement.toMemberId !== viewer.selfId) throw new ApiError("Only the recipient can choose the receiving account.", 403);
  const existing = trip.bankReceipts?.find(r => r.settlementId === settlement.id);
  if (existing) {
    if (existing.accountId !== accountId || existing.userId !== viewer.userId) {
      throw new ApiError("This settlement has already been credited to an account.", 409);
    }
    return false;
  }
  const { data, error } = await createSupabaseAdminClient().from("accounts").select("id")
    .eq("user_id", viewer.userId).eq("id", accountId).eq("archived", false).maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError("Choose an active account from your own accounts.");
  await indexTripForReceipts(viewer.userId, viewer.ownerId, trip.trip.id);
  (trip.bankReceipts ??= []).push({ settlementId: settlement.id, userId: viewer.userId, accountId,
    amountPaise: settlement.amountPaise, occurredAt: settlement.occurredAt });
  return true;
}

export async function creditTripSettlement(tripId: string, entryId: string, input: unknown) {
  const { receivedAccountId } = parse(z.object({ receivedAccountId: z.string().trim().min(1).max(160) }), input);
  await changeTrip(tripId, (trip, viewer) => {
    const settlement = trip.settlements.find(s => s.id === entryId);
    if (!settlement) throw new ApiError("Settlement not found.", 404);
    return addBankReceipt(trip, viewer, settlement, receivedAccountId);
  });
  return { id: entryId };
}

export async function recordTripEntry(tripId: string, kind: "expense" | "settlement", input: unknown) {
  let payload: TripExpense | TripSettlement;
  let receiptAccount: string | undefined;
  if (kind === "expense") {
    const { requestId, ...draft } = parse(expenseInput, input);
    if (draft.payment && !requestId) throw new ApiError("A request ID is required to file a payment.");
    try {
      payload = { ...draft, id: requestId ?? randomUUID(), splits: allocateTripSplits(draft.amountPaise, draft.splitMode, draft.splits) };
    } catch (error) {
      throw new ApiError(error instanceof Error ? error.message : "Invalid split.");
    }
  } else {
    const { requestId, receivedAccountId, ...draft } = parse(settlementInput, input);
    if (receivedAccountId && !requestId) throw new ApiError("A request ID is required to credit an account.");
    receiptAccount = receivedAccountId;
    if (draft.fromMemberId === draft.toMemberId) throw new ApiError("Choose two different members.");
    payload = { ...draft, id: requestId ?? randomUUID() };
  }

  const userId = await requireUserId();
  let linkedEntry: TripExpense | undefined;
  await changeTrip(tripId, async (trip, viewer) => {
    // Enforce these rules before examining an idempotency match. A replay
    // must not let a companion complete someone else's personal charge.
    if ("splits" in payload && payload.payment && payload.paidByMemberId !== viewer.selfId) {
      throw new ApiError("A companion’s expense cannot charge your account or card.", 403);
    }
    if ("fromMemberId" in payload && viewer.role === "member" &&
        payload.fromMemberId !== viewer.selfId && payload.toMemberId !== viewer.selfId) {
      throw new ApiError("Choose a settlement you sent or received.", 403);
    }
    const previous = [...trip.expenses, ...trip.settlements].find(entry => entry.id === payload.id);
    if (previous) {
      const { expenseId, expenseCountAtPayment, ...original } = previous as TripExpense & TripSettlement;
      // A trip-only expense may since have been filed by its payer. Retrying
      // its original shared entry must neither expose nor repeat that charge.
      if ("splits" in payload && !payload.payment) {
        delete original.payment;
        delete payload.payment;
      }
      if (!isDeepStrictEqual(original, payload)) throw new ApiError("This request was already used for another entry.", 409);
      if (receiptAccount && "toMemberId" in previous) {
        if (previous.toMemberId !== viewer.selfId) throw new ApiError("Only the recipient can choose the receiving account.", 403);
        const receipt = trip.bankReceipts?.find(r => r.settlementId === previous.id && r.userId === viewer.userId);
        if (receipt?.accountId !== receiptAccount) throw new ApiError("This request was already used with a different receiving account.", 409);
      }
      if ("splits" in payload && payload.payment && "splits" in previous) linkedEntry = previous;
      return false;
    }
    if ("splits" in payload) {
      requireMembers(trip, [payload.paidByMemberId, ...payload.splits.map(s => s.memberId)]);
      if (payload.payment) {
        await validateExpensePayment(userId, ledgerInput(payload, payload.payment));
        linkedEntry = payload;
      }
      // Pin older payments to the bills already present. A later bill must
      // never retroactively change the route taken by a recorded payment.
      for (const settlement of trip.settlements) settlement.expenseCountAtPayment ??= trip.expenses.length;
      trip.expenses.push(payload);
    } else {
      const { fromMemberId, toMemberId, amountPaise } = payload;
      requireMembers(trip, [fromMemberId, toMemberId]);
      const stats = tripStats(trip);
      const net = Object.fromEntries(stats.members.map(m => [m.memberId, m.netPaise]));
      const limit = settlementLimit(fromMemberId, toMemberId, net, trip.trip.simplifyDebts === false ? stats.suggestions : undefined);
      if (amountPaise > limit) throw new ApiError("Payment exceeds the outstanding balance between these members.");
      if (receiptAccount) await addBankReceipt(trip, viewer, payload, receiptAccount);
      trip.settlements.push({ ...payload, expenseCountAtPayment: trip.expenses.length });
    }
    return true;
  });
  if (linkedEntry) {
    try {
      return { id: payload.id, expenseId: await postPayment(userId, tripId, linkedEntry) };
    } catch {
      // The entry is already on the trip. Keep its ID so the owner can retry
      // this payment from Activity even after closing the expense form.
      return { id: payload.id, filingPending: true };
    }
  }
  return { id: payload.id };
}
