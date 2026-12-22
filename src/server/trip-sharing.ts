import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { requireUserId } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { changeOwnedTrip, readOwnedTrip, type StoredTrip } from "./trip-store";

const uuid = z.guid();
const issueSchema = z.object({ memberId: uuid, email: z.email().max(254).optional() });
const revokeSchema = z.object({ memberId: uuid });
const accessSchema = revokeSchema.extend({ access: z.enum(["remove", "restore"]) });
const tokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/) });
const addressSchema = z.object({ ownerId: uuid, tripId: uuid, memberId: uuid });
type Address = z.infer<typeof addressSchema>;
const week = 7 * 24 * 60 * 60 * 1000;

function digest(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

function unavailable(): never {
  throw new ApiError("This invitation has expired, was replaced, or has already been claimed.", 410);
}

function locator({ ownerId, tripId, memberId }: Address) {
  return digest(`trip-invite:${ownerId}:${tripId}:${memberId}`);
}

function prefix(userId: string) {
  if (!uuid.safeParse(userId).success) throw new ApiError("Sign in to continue.", 401);
  return `trip-member:${userId}:`;
}

export async function findSharedTripOwner(userId: string, tripId: string): Promise<string | null> {
  if (!uuid.safeParse(tripId).success) throw new ApiError("Trip not found.", 404);
  const { data, error } = await createSupabaseAdminClient().from("settings")
    .select("value").eq("key", prefix(userId) + tripId).maybeSingle();
  if (error) throw error;
  return data ? uuid.parse(data.value) : null;
}

// Index records support discovery. The canonical document is the authority on membership.
export async function listSharedTripOwners(userId: string) {
  const start = prefix(userId);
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

function requireGuestSeat(trip: StoredTrip, memberId: string) {
  const member = trip.members.find(m => m.id === memberId);
  if (!member) throw new ApiError("Member not found.", 404);
  if (member.isSelf) throw new ApiError("The organizer already has trip access.", 409);
  return member;
}

export async function issueTripInvite(tripId: string, input: unknown) {
  const ownerId = await requireUserId();
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) throw new ApiError("Choose a trip member and enter a valid email if restricting this link.");
  const { memberId, email } = parsed.data;
  const secret = randomBytes(32).toString("base64url");
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + week).toISOString();
  const address = { ownerId, tripId, memberId };
  const lookup = locator(address);
  await changeOwnedTrip(ownerId, tripId, trip => {
    requireGuestSeat(trip, memberId);
    if (trip.memberAccounts?.[memberId]) throw new ApiError("This member has already joined.", 409);
    trip.invitations ??= {};
    trip.invitations[memberId] = {
      digest: digest(secret), issuedAt: issuedAt.toISOString(), expiresAt,
      ...(email && { email: email.toLowerCase() }),
    };
    return true;
  });
  // One stable routing record per seat, including after reissues. It carries no invite secret.
  const { error } = await createSupabaseAdminClient().from("settings").upsert({
    key: `trip-invite:${lookup}`, value: JSON.stringify(address),
  }, { onConflict: "key" });
  if (error) throw error;
  return { token: lookup + "." + secret, expiresAt };
}

export async function revokeTripInvite(tripId: string, input: unknown) {
  const ownerId = await requireUserId();
  const parsed = revokeSchema.safeParse(input);
  if (!parsed.success) throw new ApiError("Choose a trip member.");
  const { memberId } = parsed.data;
  await changeOwnedTrip(ownerId, tripId, trip => {
    requireGuestSeat(trip, memberId);
    if (trip.memberAccounts?.[memberId]) throw new ApiError("This member has already joined.", 409);
    if (!trip.invitations?.[memberId]) return false;
    delete trip.invitations[memberId];
    return true;
  });
  return { revoked: true };
}

export async function changeTripMemberAccess(tripId: string, input: unknown) {
  const ownerId = await requireUserId();
  const parsed = accessSchema.safeParse(input);
  if (!parsed.success) throw new ApiError("Choose a joined member and an access change.");
  const { memberId, access } = parsed.data;
  const suspended = access === "remove";
  await changeOwnedTrip(ownerId, tripId, trip => {
    requireGuestSeat(trip, memberId);
    if (!trip.memberAccounts?.[memberId]) throw new ApiError("This member has not joined yet.", 409);
    if (Boolean(trip.suspendedMembers?.[memberId]) === suspended) return false;
    trip.suspendedMembers ??= {};
    trip.suspendedMembers[memberId] = suspended;
    return true;
  });
  return { access: suspended ? "removed" : "restored" };
}

async function resolveToken(input: unknown) {
  const parsed = tokenSchema.safeParse(input);
  if (!parsed.success) return unavailable();
  const [lookup, secret] = parsed.data.token.split(".");
  const { data, error } = await createSupabaseAdminClient().from("settings")
    .select("value").eq("key", `trip-invite:${lookup}`).maybeSingle();
  if (error) throw error;
  if (!data) return unavailable();
  return { ...addressSchema.parse(JSON.parse(data.value)), secretDigest: digest(secret) };
}

type ResolvedInvite = Awaited<ReturnType<typeof resolveToken>>;

function inspectInvite(trip: StoredTrip, invite: ResolvedInvite, actor: string) {
  const { memberId, ownerId, secretDigest } = invite;
  const saved = trip.invitations?.[memberId];
  if (!saved || trip.suspendedMembers?.[memberId] || saved.digest.length !== secretDigest.length ||
    !timingSafeEqual(Buffer.from(saved.digest), Buffer.from(secretDigest))) return unavailable();
  const who = trip.memberAccounts?.[memberId];
  const alreadyJoined = who === actor;
  if ((!alreadyJoined && Date.parse(saved.expiresAt) <= Date.now()) || (who && !alreadyJoined)) return unavailable();
  if (ownerId === actor || (!alreadyJoined && Object.values(trip.memberAccounts ?? {}).includes(actor))) {
    throw new ApiError("Your account already has a place on this trip.", 409);
  }
  const member = requireGuestSeat(trip, memberId);
  const issuedAt = saved.issuedAt ? Date.parse(saved.issuedAt) : Date.parse(saved.expiresAt) - week;
  return { memberName: member.name, issuedAt, expiresAt: saved.expiresAt, email: saved.email, alreadyJoined };
}

async function loadInvite(input: unknown, actor: string) {
  const invite = await resolveToken(input);
  const trip = await readOwnedTrip(invite.ownerId, invite.tripId);
  const state = inspectInvite(trip, invite, actor);
  if (state.email && !state.alreadyJoined) {
    const { data, error } = await (await createSupabaseServerClient()).auth.getUser();
    if (error || data.user?.id !== actor || !data.user.email_confirmed_at ||
      data.user.email?.toLowerCase() !== state.email || !(Date.parse(data.user.created_at) <= state.issuedAt)) {
      throw new ApiError("Use the matching account that existed when this link was created. For a newer account, ask the organizer for a fresh link.", 403);
    }
  }
  return { invite, tripName: trip.trip.name, memberName: state.memberName, expiresAt: state.expiresAt };
}

export async function previewTripInvite(input: unknown) {
  const { tripName, memberName, expiresAt } = await loadInvite(input, await requireUserId());
  return { tripName, memberName, expiresAt };
}

async function reserveMembershipIndex(actor: string, invite: Address) {
  const { tripId, ownerId } = invite;
  const db = createSupabaseAdminClient();
  // A trip's URL is its ID. Do not shadow a different trip this account can already open.
  const own = await db.from("settings").select("key").eq("key", `trip:${actor}:${tripId}`).maybeSingle();
  if (own.error) throw own.error;
  if (own.data) throw new ApiError("Your account already has another trip at this address.", 409);
  const { error } = await db.from("settings").insert({ key: prefix(actor) + tripId, value: ownerId });
  if (!error) return;
  if (error.code !== "23505") throw error;
  if (await findSharedTripOwner(actor, tripId) !== ownerId) {
    throw new ApiError("Your account already has another trip at this address.", 409);
  }
}

export async function acceptTripInvite(input: unknown) {
  const actor = await requireUserId();
  const { invite } = await loadInvite(input, actor);
  // Reserve discovery first: a lost response after the canonical CAS cannot strand a joined guest.
  // A racing revocation or failed claim leaves an inert index; readers always check the canonical seat.
  await reserveMembershipIndex(actor, invite);
  await changeOwnedTrip(invite.ownerId, invite.tripId, trip => {
    const state = inspectInvite(trip, invite, actor);
    if (state.alreadyJoined) return false;
    trip.memberAccounts ??= {};
    trip.memberAccounts[invite.memberId] = actor;
    return true;
  });
  return { id: invite.tripId };
}
