import { ApiError, handle, handleRead, type Params } from "@/lib/api";
import { archiveTrip, getTrip } from "@/server/trips";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: Params) {
  const { id } = await params;
  return handleRead(() => getTrip(id));
}

export async function PATCH(request: Request, { params }: Params) {
  return handle(async () => {
    const input = await request.json().catch(() => null);
    if (typeof input?.archived !== "boolean") throw new ApiError("Choose archive or restore.");
    return archiveTrip((await params).id, input.archived);
  });
}
