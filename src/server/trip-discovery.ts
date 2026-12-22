import "server-only";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const uuid = z.guid();

export function membershipPrefix(userId: string) {
  if (!uuid.safeParse(userId).success) throw new ApiError("Sign in to continue.", 401);
  return `trip-member:${userId}:`;
}

export async function findSharedTripOwner(userId: string, tripId: string): Promise<string | null> {
  if (!uuid.safeParse(tripId).success) throw new ApiError("Trip not found.", 404);
  const { data, error } = await createSupabaseAdminClient().from("settings")
    .select("value").eq("key", membershipPrefix(userId) + tripId).maybeSingle();
  if (error) throw error;
  return data ? uuid.parse(data.value) : null;
}

// Index records support discovery. The canonical document is the authority on membership.
export async function listSharedTripOwners(userId: string) {
  const start = membershipPrefix(userId);
  const db = createSupabaseAdminClient();
  const trips: { ownerId: string; tripId: string }[] = [];
  let cursor = start;
  for (;;) {
    const { data, error } = await db.from("settings").select("key,value").like("key", start + "%")
      .gt("key", cursor).order("key").limit(100);
    if (error) throw error;
    if (!data?.length) return trips;
    for (const row of data) {
      trips.push({ tripId: uuid.parse(row.key.slice(start.length)), ownerId: uuid.parse(row.value) });
    }
    cursor = data[data.length - 1].key;
  }
}
