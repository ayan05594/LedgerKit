const pendingInviteKey = "ledgerkit:pending-trip-invite";
const validToken = /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/;

/** Capture the fragment on the join page; the invite is private to this tab. */
export function readTripInvitation() {
  const fragment = window.location.hash.slice(1);
  try {
    if (fragment) {
      window.sessionStorage.removeItem(pendingInviteKey);
      if (!validToken.test(fragment)) return null;
      window.sessionStorage.setItem(pendingInviteKey, fragment);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    const token = window.sessionStorage.getItem(pendingInviteKey);
    return token && validToken.test(token) ? token : null;
  } catch {
    // Storage can be unavailable in private browsing. Preserve the fragment.
    return validToken.test(fragment) ? fragment : null;
  }
}

export function forgetTripInvitation() {
  try { window.sessionStorage.removeItem(pendingInviteKey); } catch { /* Storage is optional. */ }
}

/** Only fixed internal destinations can be selected by the invitation flow. */
export function tripAuthDestination(destination: string) {
  const here = new URL(window.location.href);
  if (here.searchParams.get("tripInvite") !== "1") return destination;
  const next = new URL(destination, here.origin);
  if (next.origin !== here.origin) return "/";
  const fragment = validToken.test(here.hash.slice(1)) ? here.hash : "";
  if (next.pathname === "/") return "/trips/join" + fragment;
  if (!["/login", "/register", "/onboarding/cards"].includes(next.pathname)) return destination;
  next.searchParams.set("tripInvite", "1");
  return next.pathname + next.search + fragment;
}

export function inviteAuthHref(path: "/login" | "/register" | "/onboarding/cards") {
  const hash = window.location.hash;
  return path + "?tripInvite=1" + (validToken.test(hash.slice(1)) ? hash : "");
}

export function buildTripInviteUrl(token: string) {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  const origin = configured ? new URL(configured).origin : window.location.origin;
  const url = new URL("/trips/join", origin);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Set a valid LedgerKit app URL.");
  url.hash = token;
  return url;
}
