import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { requireUserId } from "@/lib/auth";
import { changeOwnedTrip, insertOwnedTrip, ownedTrips, readOwnedTrip, type StoredTrip } from "./trip-store";
import { findSharedTripOwner, listSharedTripOwners } from "./trip-sharing";
import { expenseSchema } from "@/lib/validation";
import { tripLedgerExpenseId } from "@/lib/trip-ledger-link";
import { createExpense, validateExpensePayment } from "@/server/mutations";
import {
  allocateTripSplits, tripStats,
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
const memberInput = z.object({ requestId, name });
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
  requestId, fromMemberId: memberId, toMemberId: memberId, amountPaise: amount,
  occurredAt: z.iso.date(), note: z.string().trim().max(400).default(""),
});

function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError(parsed.error.issues[0].message);
  return parsed.data;
}

interface Viewer {
  role: "owner" | "member";
  selfId: string;
}

function viewerFor(detail: StoredTrip, ownerId: string, actorId: string): Viewer {
  const owner = ownerId === actorId;
  const member = detail.members.find(m => owner ? m.isSelf : detail.memberAccounts?.[m.id] === actorId);
  if (!member || (!owner && detail.suspendedMembers?.[member.id])) throw new ApiError("Trip not found.", 404);
  return { role: owner ? "owner" : "member", selfId: member.id };
}

function viewTrip(detail: StoredTrip, viewer: Viewer): TripDetail {
  const members: TripDetail["members"] = detail.members.map(m => {
    const isSelf = m.id === viewer.selfId;
    const linked = m.isSelf || Boolean(detail.memberAccounts?.[m.id]);
    const invitation = viewer.role === "owner" && !linked ? detail.invitations?.[m.id] : undefined;
    return {
      id: m.id, name: m.isSelf && !isSelf && m.name === "You" ? "Trip organizer" : m.name,
      isSelf, linked,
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
  return { trip: detail.trip, members, expenses, settlements: detail.settlements, role: viewer.role };
}

function isMissing(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

async function locateTrip(actorId: string, tripId: string) {
  try {
    const detail = await readOwnedTrip(actorId, tripId);
    return { ownerId: actorId, detail };
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  const ownerId = await findSharedTripOwner(actorId, tripId);
  if (!ownerId) throw new ApiError("Trip not found.", 404);
  const detail = await readOwnedTrip(ownerId, tripId);
  viewerFor(detail, ownerId, actorId);
  return { ownerId, detail };
}

export async function getTrip(id: string): Promise<TripDetail> {
  const actorId = await requireUserId();
  const { detail, ownerId } = await locateTrip(actorId, id);
  return viewTrip(detail, viewerFor(detail, ownerId, actorId));
}

async function readCollection<T>(project: (detail: TripDetail) => T): Promise<T[]> {
  const actorId = await requireUserId();
  const records = new Map<string, { createdAt: string; item: T }>();
  function add(detail: StoredTrip, ownerId: string) {
    const viewer = viewerFor(detail, ownerId, actorId);
    records.set(detail.trip.id, { createdAt: detail.createdAt, item: project(viewTrip(detail, viewer)) });
  }
  for await (const trip of ownedTrips(actorId)) add(trip, actorId);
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
    return {
      trip: detail.trip, role: detail.role, shared: detail.role === "member" || detail.members.filter(m => m.linked && m.accessState !== "suspended").length > 1,
      members: detail.members.slice(0, 3), memberCount: stats.memberCount,
      totalSpentPaise: stats.totalSpentPaise, expenseCount: stats.expenseCount,
      selfSharePaise: self?.sharePaise ?? 0, selfNetPaise: self?.netPaise ?? 0,
    };
  });
}

async function changeTrip(tripId: string, change: (trip: StoredTrip, viewer: Viewer) => boolean | Promise<boolean>) {
  const actorId = await requireUserId();
  const { ownerId } = await locateTrip(actorId, tripId);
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
    if (!isDeepStrictEqual(existing.trip, { ...trip, id: existing.trip.id }) || existing.initialMemberCount !== names.length ||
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
  const { requestId, name } = parse(memberInput, input);
  const id = requestId ?? randomUUID();
  await changeTrip(tripId, (trip, viewer) => {
    if (viewer.role !== "owner") throw new ApiError("Only the trip organizer can add members.", 403);
    const previous = trip.members.find(m => m.id === id);
    if (previous && previous.name === name) return false;
    if (previous) throw new ApiError("This request was already used for another member.", 409);
    checkNames([...trip.members.map(m => m.name), name]);
    trip.members.push({ id, name, isSelf: false });
    return true;
  });
  return { id };
}

function requireMembers(trip: TripDetail, ids: string[]) {
  const members = new Set(trip.members.map(m => m.id));
  if (ids.some(id => !members.has(id))) throw new ApiError("Choose members from this trip.");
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

export async function recordTripEntry(tripId: string, kind: "expense" | "settlement", input: unknown) {
  let payload: TripExpense | TripSettlement;
  if (kind === "expense") {
    const { requestId, ...draft } = parse(expenseInput, input);
    if (draft.payment && !requestId) throw new ApiError("A request ID is required to file a payment.");
    try {
      payload = { ...draft, id: requestId ?? randomUUID(), splits: allocateTripSplits(draft.amountPaise, draft.splitMode, draft.splits) };
    } catch (error) {
      throw new ApiError(error instanceof Error ? error.message : "Invalid split.");
    }
  } else {
    const { requestId, ...draft } = parse(settlementInput, input);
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
      const { expenseId, ...original } = previous as TripExpense;
      if (!isDeepStrictEqual(original, payload)) throw new ApiError("This request was already used for another entry.", 409);
      if ("splits" in previous && previous.payment) linkedEntry = previous;
      return false;
    }
    if ("splits" in payload) {
      requireMembers(trip, [payload.paidByMemberId, ...payload.splits.map(s => s.memberId)]);
      const isSelf = payload.paidByMemberId === viewer.selfId;
      if (isSelf && !payload.payment) throw new ApiError("Choose the account or card you paid with.");
      if (payload.payment) {
        await validateExpensePayment(userId, ledgerInput(payload, payload.payment));
        linkedEntry = payload;
      }
      trip.expenses.push(payload);
    } else {
      const { fromMemberId, toMemberId, amountPaise } = payload;
      requireMembers(trip, [fromMemberId, toMemberId]);
      const balances = tripStats(trip).members;
      const debt = -balances.find(m => m.memberId === fromMemberId)!.netPaise;
      const credit = balances.find(m => m.memberId === toMemberId)!.netPaise;
      if (amountPaise > Math.min(debt, credit)) throw new ApiError("Payment exceeds the outstanding balance between these members.");
      trip.settlements.push(payload);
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
