import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  buildTripInviteUrl, forgetTripInvitation, inviteAuthHref, readTripInvitation, tripAuthDestination,
} from "../src/lib/trip-invite-navigation";

const app = "https://ledger.example.test";
const token = "a".repeat(43) + "." + "b".repeat(43);
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

function browser(path: string, disableStorage = false) {
  const contents = new Map<string, string>();
  const location = new URL(path, app);
  const sessionStorage = {
    getItem(key: string) { return contents.get(key) ?? null; },
    setItem(key: string, value: string) {
      if (disableStorage) throw new Error("Storage disabled");
      contents.set(key, value);
    },
    removeItem(key: string) { contents.delete(key); },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location, sessionStorage, history: {
      replaceState(_state: unknown, _title: string, next: string) { location.href = new URL(next, location).href; },
    } },
  });
  return location;
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
});

test("capturing an invitation removes the fragment, survives reload and clears after joining", () => {
  const location = browser("/trips/join#" + token);
  assert.equal(readTripInvitation(), token);
  assert.equal(location.href, app + "/trips/join");
  assert.equal(readTripInvitation(), token);
  assert.equal(inviteAuthHref("/login"), "/login?tripInvite=1");
  forgetTripInvitation();
  assert.equal(readTripInvitation(), null);
});

test("invited sign-in and onboarding preserve the fixed join destination", () => {
  browser("/register?tripInvite=1");
  assert.equal(tripAuthDestination("/login"), "/login?tripInvite=1");
  assert.equal(tripAuthDestination("/onboarding/cards"), "/onboarding/cards?tripInvite=1");
  assert.equal(tripAuthDestination("/login?walletSaved=1"), "/login?walletSaved=1&tripInvite=1");
  assert.equal(tripAuthDestination("/"), "/trips/join");
  assert.equal(tripAuthDestination("https://outside.example.test"), "/");
  browser("/login");
  assert.equal(tripAuthDestination("/"), "/");
});

test("storage-disabled browsers carry an invite through the fragment only", () => {
  browser("/trips/join#" + token, true);
  assert.equal(readTripInvitation(), token);
  assert.equal(inviteAuthHref("/register"), "/register?tripInvite=1#" + token);
  browser("/onboarding/cards?tripInvite=1#" + token, true);
  assert.equal(tripAuthDestination("/"), "/trips/join#" + token);
});

test("malformed fragments cannot resume an earlier invite", () => {
  const location = browser("/trips/join#" + token);
  readTripInvitation();
  location.hash = "#https://outside.example.test/";
  assert.equal(readTripInvitation(), null);
  location.hash = "";
  assert.equal(readTripInvitation(), null);
});

test("share links use the configured app origin and never put the token in the query string", () => {
  browser("/trips/fixture");
  process.env.NEXT_PUBLIC_APP_URL = "https://deployed.example.test";
  assert.equal(buildTripInviteUrl(token).href, "https://deployed.example.test/trips/join#" + token);
  delete process.env.NEXT_PUBLIC_APP_URL;
  assert.equal(buildTripInviteUrl(token).href, app + "/trips/join#" + token);
});
