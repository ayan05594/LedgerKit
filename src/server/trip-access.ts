import "server-only";
import { ApiError } from "@/lib/api";
import { findSharedTripOwner } from "./trip-discovery";
import { readOwnedTrip, type StoredTrip } from "./trip-store";
import type { TripMember } from "@/lib/trips";

export function organizerSeat(trip: StoredTrip) {
  return trip.members.find(member => trip.organizerMemberId ? member.id === trip.organizerMemberId : member.isSelf);
}

export function memberAccount(trip: StoredTrip, storageOwnerId: string, member: TripMember) {
  return member.isSelf ? storageOwnerId : trip.memberAccounts?.[member.id];
}

export function assertTripOrganizer(trip: StoredTrip, storageOwnerId: string, actorId: string) {
  const member = organizerSeat(trip);
  if (!member || member.departedAt || trip.suspendedMembers?.[member.id] || memberAccount(trip, storageOwnerId, member) !== actorId) {
    throw new ApiError("Trip not found.", 404);
  }
}

/** Locate the immutable storage row. Callers authorize its current revision before use. */
export async function locateTripStorage(actorId: string, tripId: string) {
  try {
    return { ownerId: actorId, detail: await readOwnedTrip(actorId, tripId) };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
  const ownerId = await findSharedTripOwner(actorId, tripId);
  if (!ownerId) throw new ApiError("Trip not found.", 404);
  return { ownerId, detail: await readOwnedTrip(ownerId, tripId) };
}

export async function resolveTripOrganizer(actorId: string, tripId: string) {
  const { ownerId, detail } = await locateTripStorage(actorId, tripId);
  assertTripOrganizer(detail, ownerId, actorId);
  return ownerId;
}
