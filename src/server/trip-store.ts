import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { TripDetail } from "@/lib/trips";

export interface StoredTrip extends TripDetail {
  createdAt: string;
  initialMemberCount: number;
  memberAccounts?: Record<string, string>;
  suspendedMembers?: Record<string, boolean>;
  invitations?: Record<string, { digest: string; issuedAt?: string; expiresAt: string; email?: string }>;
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

export async function changeOwnedTrip(ownerId: string, tripId: string, change: (trip: StoredTrip) => boolean | Promise<boolean>) {
  const rowKey = key(ownerId, tripId);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { detail, revision } = await readRow(rowKey);
    if (!await change(detail)) return;
    const { data, error } = await createSupabaseAdminClient().from("settings")
      .update({ value: encode(detail) }).eq("key", rowKey)
      .like("value", revision + ":%").select("key").maybeSingle();
    if (error) throw error;
    if (data) return;
  }
  throw new ApiError("Trip activity changed while saving. Please try again.", 409);
}
