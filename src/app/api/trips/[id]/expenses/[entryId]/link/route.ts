import { ApiError, handle, type Params } from "@/lib/api";
import { linkTripExpense } from "@/server/trips";

export async function POST(request: Request, { params }: Params<"id" | "entryId">) {
  const { id, entryId } = await params;
  return handle(async () => {
    const body = await request.text();
    let input: unknown = {};
    if (body.trim()) {
      try {
        input = JSON.parse(body);
      } catch {
        throw new ApiError("The payment details must be valid JSON.");
      }
    }
    return linkTripExpense(id, entryId, input);
  });
}
