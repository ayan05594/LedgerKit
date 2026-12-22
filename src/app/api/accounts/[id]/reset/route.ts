import { z } from "zod";
import { ApiError, handle, type Params } from "@/lib/api";
import { resetAccount } from "@/server/mutations";

const schema = z.object({
  targetBalancePaise: z.number().int(),
  resetSettings: z.boolean(),
});

export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError("Enter a valid balance and reset option.");
    const { id } = await params;
    const { targetBalancePaise, resetSettings } = parsed.data;
    return { id: await resetAccount(id, targetBalancePaise, resetSettings) };
  });
}
