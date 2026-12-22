import { handle } from "@/lib/api";
import { previewTripInvite } from "@/server/trip-sharing";

export async function POST(request: Request) {
  return handle(async () => previewTripInvite(await request.json().catch(() => null)));
}
