import "server-only";
import { createSupabaseAdminClient } from "./admin";
import { fromSupabaseRows } from "./rows";

/** Bound the size of PostgREST's URL-encoded IN filter, including long trip IDs. */
export async function readExpenseChildren<T>(table: "adjustments" | "refunds", userId: string, expenseIds: string[]) {
  const admin = createSupabaseAdminClient();
  const batches: string[][] = [];
  let bytes = 0;
  for (const id of expenseIds) {
    const cost = encodeURIComponent(id).length + 3;
    if (!batches.length || bytes + cost > 5000) {
      batches.push([]);
      bytes = 0;
    }
    batches[batches.length - 1].push(id);
    bytes += cost;
  }
  const rows = await Promise.all(batches.map(async batch => {
    const { data, error } = await admin.from(table).select("*").eq("user_id", userId).in("expense_id", batch);
    if (error) throw error;
    return fromSupabaseRows<T>(data);
  }));
  return rows.flat();
}
