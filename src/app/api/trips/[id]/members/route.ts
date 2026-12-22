import { handle, type Params } from "@/lib/api";
import { addTripMember } from "@/server/trips";

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return handle(async () => addTripMember(id, await request.json().catch(() => null)));
}
