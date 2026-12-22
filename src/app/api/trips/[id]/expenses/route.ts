import { handle, type Params } from "@/lib/api";
import { recordTripEntry } from "@/server/trips";

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return handle(async () => recordTripEntry(id, "expense", await request.json().catch(() => null)));
}
