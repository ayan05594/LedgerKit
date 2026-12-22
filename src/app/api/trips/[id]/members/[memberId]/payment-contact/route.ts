import { handle, type Params } from "@/lib/api";
import { updateTripPaymentContact } from "@/server/trips";

export async function POST(request: Request, { params }: Params<"id" | "memberId">) {
  const { id, memberId } = await params;
  return handle(async () => updateTripPaymentContact(id, memberId, await request.json().catch(() => null)));
}
