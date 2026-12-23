import { ApiError, handle, handleRead, type Params } from "@/lib/api";
import { archiveTrip, getTrip, setTripSimplifyDebts } from "@/server/trips";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: Params) {
  const { id } = await params;
  return handleRead(() => getTrip(id));
}

export async function PATCH(request: Request, { params }: Params) {
  return handle(async () => {
    const input = await request.json().catch(() => null);
    const { id } = await params;
    if (typeof input?.archived === "boolean" && Object.keys(input).length === 1) return archiveTrip(id, input.archived);
    if (typeof input?.simplifyDebts === "boolean" && Object.keys(input).length === 1) return setTripSimplifyDebts(id, input.simplifyDebts);
    throw new ApiError("Choose a trip setting to update.");
  });
}
