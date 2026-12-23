import assert from "node:assert/strict";
import Module from "node:module";

// Exercise the route with real Request/Response objects and no external services.
function provide(id: string, exports: object) {
  const path = require.resolve(id);
  const stub = new Module(path);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[path] = stub;
}

async function main() {
  let signIn: () => unknown;
  let createClient: () => unknown = () => ({ auth: { signInWithPassword: () => signIn() } });
  let onboardingReads = 0;
  provide("server-only", {});
  provide("@/lib/supabase/server", { createSupabaseServerClient: () => createClient() });
  provide("@/server/card-selection", {
    getCardOnboardingStatus: () => {
      onboardingReads++;
      return { completed: false };
    },
  });

  const { POST }: typeof import("../src/app/api/auth/login/route") = require("../src/app/api/auth/login/route");
  async function login() {
    return POST(new Request("http://localhost/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "member@example.test", password: "fixture" }),
    }));
  }

  let credentialsMessage: string | undefined;
  for (const error of [
    { code: "invalid_credentials", status: 400 },
    { message: "Invalid login credentials", status: 400 },
    { code: "user_not_found", status: 404 },
    { code: "user_banned", status: 403 },
    { code: "email_not_confirmed", status: 400 },
  ]) {
    signIn = () => ({ data: null, error });
    const response = await login();
    assert.equal(response.status, 401);
    const body = await response.json();
    credentialsMessage ??= body.error;
    assert.equal(body.error, credentialsMessage, "account state must stay private");
  }

  for (const error of [
    { status: 401, message: "Invalid API key" },
    { status: 0, message: "fetch failed" },
    { status: 503, code: "unexpected_failure" },
    { status: 400, code: "email_provider_disabled" },
  ]) {
    signIn = () => ({ data: null, error });
    const response = await login();
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /sign-in service is unavailable/);
  }

  signIn = () => ({ data: null, error: { status: 429 } });
  const limited = await login();
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).error, /wait/i);

  signIn = () => { throw new TypeError("fetch failed"); };
  assert.equal((await login()).status, 503);
  assert.equal(onboardingReads, 0);
  signIn = () => ({ data: { user: { id: "fixture", app_metadata: {} } }, error: null });
  const success = await login();
  assert.equal(success.status, 200);
  assert.equal((await success.json()).data.redirectTo, "/onboarding/cards");
  assert.equal(onboardingReads, 1);

  createClient = () => { throw new Error("missing configuration"); };
  assert.equal((await login()).status, 503);
  console.log("Login handles credential, configuration, transport and rate-limit errors.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
