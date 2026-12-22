import { handle } from "@/lib/api";
import { creditTripSettlement } from "@/server/trips";

export async function POST(request: Request, { params }: { params: Promise<{ id: string; entryId: string }> }) {
  const { id, entryId } = await params;
  return handle(async () => creditTripSettlement(id, entryId, await request.json().catch(() => null)));
}
