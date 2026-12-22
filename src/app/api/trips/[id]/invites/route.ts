import { handle, type Params } from "@/lib/api";
import { issueTripInvite, revokeTripInvite, changeTripMemberAccess } from "@/server/trip-sharing";

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return handle(async () => issueTripInvite(id, await request.json().catch(() => null)));
}

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  return handle(async () => revokeTripInvite(id, await request.json().catch(() => null)));
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  return handle(async () => changeTripMemberAccess(id, await request.json().catch(() => null)));
}
