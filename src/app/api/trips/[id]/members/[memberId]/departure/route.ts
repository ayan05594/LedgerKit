import { ApiError, handle, type Params } from "@/lib/api";
import { departTripMember } from "@/server/trips";
import { z } from "zod";

const inputSchema = z.strictObject({ successorMemberId: z.guid().optional() });

export async function POST(request: Request, { params }: Params<"id" | "memberId">) {
  return handle(async () => {
    const input = request.body ? await request.json().catch(() => null) : {};
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new ApiError("Choose a valid organizer for this trip.");
    const { id, memberId } = await params;
    return departTripMember(id, memberId, parsed.data.successorMemberId);
  });
}
