import { handle, handleRead } from "@/lib/api";
import { createTrip, listTrips, listTripSummaries } from "@/server/trips";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("view") === "summary") {
    return handleRead(listTripSummaries);
  }
  return handleRead(listTrips);
}

export async function POST(request: Request) {
  return handle(async () => createTrip(await request.json().catch(() => null)));
}
