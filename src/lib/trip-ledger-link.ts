const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function tripLedgerExpenseId(userId: string, tripId: string, entryId: string) {
  if (![userId, tripId, entryId].every(id => uuid.test(id))) {
    throw new Error("Invalid trip expense identifier.");
  }
  return `trip:${userId}:${tripId}:${entryId}`;
}

function parseLink(id: string) {
  const [prefix, userId, tripId, entryId, ...rest] = id.split(":");
  if (prefix !== "trip" || rest.length || ![userId, tripId, entryId].every(part => uuid.test(part))) {
    return null;
  }
  return { tripId, entryId };
}

export function tripIdFromExpenseId(id: string) {
  return parseLink(id)?.tripId ?? null;
}

export function tripExpenseHref(id: string) {
  const link = parseLink(id);
  return link ? `/trips/${link.tripId}#expense-${link.entryId}` : null;
}
