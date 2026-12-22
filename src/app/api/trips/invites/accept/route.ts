import { handle } from "@/lib/api";
import { acceptTripInvite } from "@/server/trip-sharing";

export async function POST(request: Request) {
  return handle(async () => acceptTripInvite(await request.json().catch(() => null)));
}
