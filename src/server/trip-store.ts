import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { TripDetail, TripPaymentContact } from "@/lib/trips";

export interface StoredTrip extends TripDetail {
  /** The original storage-owner seat is the organizer on older trips. */
  organizerMemberId?: string;
  members: Array<TripDetail["members"][number] & { departureOrder?: number; successorMemberId?: string }>;
  bankReceipts?: TripBankReceipt[];
  createdAt: string;
  initialMemberCount: number;
  /** An organizer-supplied destination is usable only while the companion is unlinked. */
  paymentContacts?: Record<string, { enteredByMember: boolean; contact: TripPaymentContact }>;
  memberAccounts?: Record<string, string>;
  suspendedMembers?: Record<string, boolean>;
  invitations?: Record<string, { digest: string; issuedAt?: string; expiresAt: string; email?: string; departuresAtIssue?: number }>;
}

/** A private credit committed in the same revision as the shared settlement. */
export interface TripBankReceipt {
  settlementId: string;
  userId: string;
  accountId: string;
  amountPaise: number;
  occurredAt: string;
}

// The index contains no money. A failed or retried trip save can safely leave
// an index entry behind. Only credits in committed trip revisions are counted.
function receiptPrefix(userId: string) {
  return `trip-receipts:${z.guid().parse(userId)}:`;
}

export async function indexTripForReceipts(userId: string, ownerId: string, tripId: string) {
  const canonicalKey = key(ownerId, tripId);
  const { error } = await createSupabaseAdminClient().from("settings").insert({
    key: receiptPrefix(userId) + ownerId + ":" + tripId, value: canonicalKey,
  });
  if (error && error.code !== "23505") throw error;
}

export async function listTripBankReceipts(userId: string): Promise<TripBankReceipt[]> {
  const db = createSupabaseAdminClient();
  const start = receiptPrefix(userId);
  const receipts: TripBankReceipt[] = [];
  let cursor = start;
  for (;;) {
    const indices = await db.from("settings").select("key,value").like("key", start + "%")
      .gt("key", cursor).order("key").limit(60);
    if (indices.error) throw indices.error;
    if (!indices.data?.length) return receipts;
    const documents = await db.from("settings").select("value").in("key", indices.data.map(row => row.value));
    if (documents.error) throw documents.error;
    for (const row of documents.data ?? []) {
      // Membership changes and archiving do not alter prior bank activity.
      for (const receipt of decode(row.value).detail.bankReceipts ?? []) {
        if (receipt.userId === userId) receipts.push(receipt);
      }
    }
    cursor = indices.data[indices.data.length - 1].key;
  }
}

function prefix(ownerId: string) {
  if (!z.guid().safeParse(ownerId).success) throw new ApiError("A valid account is required.", 401);
  return `trip:${ownerId}:`;
}

function key(ownerId: string, tripId: string) {
  if (!z.guid().safeParse(tripId).success) throw new ApiError("Trip not found.", 404);
  return prefix(ownerId) + tripId;
}

function encode(detail: StoredTrip) {
  return randomUUID() + ":" + JSON.stringify(detail);
}

function decode(value: string) {
  const revision = value.slice(0, 36);
  if (value[36] !== ":" || !z.uuid().safeParse(revision).success) throw new Error("Trip data could not be read.");
  return { revision, detail: JSON.parse(value.slice(37)) as StoredTrip };
}

async function readRow(rowKey: string) {
  const { data, error } = await createSupabaseAdminClient().from("settings")
    .select("value").eq("key", rowKey).maybeSingle();
  if (error) throw error;
  if (!data) throw new ApiError("Trip not found.", 404);
  return decode(data.value);
}

// Raw canonical storage. Callers must authorize access before exposing or changing a trip.
export async function readOwnedTrip(ownerId: string, tripId: string): Promise<StoredTrip> {
  return (await readRow(key(ownerId, tripId))).detail;
}

export async function insertOwnedTrip(ownerId: string, detail: StoredTrip) {
  const { error } = await createSupabaseAdminClient().from("settings").insert({
    key: key(ownerId, detail.trip.id), value: encode(detail),
  });
  if (error?.code === "23505") return false;
  if (error) throw error;
  return true;
}

export async function* ownedTrips(ownerId: string) {
  const db = createSupabaseAdminClient();
  const start = prefix(ownerId);
  let cursor = start;
  for (;;) {
    const { data, error } = await db.from("settings").select("key,value")
      .like("key", start + "%").gt("key", cursor).order("key").limit(100);
    if (error) throw error;
    if (!data?.length) return;
    for (const row of data) yield decode(row.value).detail;
    cursor = data[data.length - 1].key;
  }
}

export async function changeOwnedTrip(ownerId: string, tripId: string, change: (trip: StoredTrip) => boolean | Promise<boolean>, allowArchived = false) {
  const rowKey = key(ownerId, tripId);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { detail, revision } = await readRow(rowKey);
    if (detail.trip.archivedAt && !allowArchived) throw new ApiError("Restore this trip before making changes.", 409);
    if (!await change(detail)) return;
    const { data, error } = await createSupabaseAdminClient().from("settings")
      .update({ value: encode(detail) }).eq("key", rowKey)
      .like("value", revision + ":%").select("key").maybeSingle();
    if (error) throw error;
    if (data) return;
  }
  throw new ApiError("Trip activity changed while saving. Please try again.", 409);
}
