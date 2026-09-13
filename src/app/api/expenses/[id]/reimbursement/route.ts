import { recordReimbursement, writeOffReimbursement } from "@/server/mutations";
import { ApiError, handle, type Params } from "@/lib/api";
import { expenseReimbursementReceiptSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const body = await request.json().catch(() => {
    throw new ApiError("Request body must be valid JSON.", 400);
  }) as { action?: "record" | "write_off" };
  return handle(async () => {
    if (body.action === "write_off") return { done: await writeOffReimbursement(id) };
    if (body.action !== "record") throw new ApiError("Invalid reimbursement action.", 400);
    const parsed = expenseReimbursementReceiptSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        parsed.error.issues[0]?.message ?? "Invalid reimbursement payment.",
        400,
      );
    }
    return { done: await recordReimbursement(id, parsed.data) };
  });
}
