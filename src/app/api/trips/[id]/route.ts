import { handleRead, type Params } from "@/lib/api";
import { getTrip } from "@/server/trips";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: Params) {
  const { id } = await params;
  return handleRead(() => getTrip(id));
}
