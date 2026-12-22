"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Luggage } from "lucide-react";
import { Button, Spinner } from "@/components/ui/primitives";
import { acceptTripInvite, ClientRequestError, previewTripInvite, useSessionProfile } from "@/lib/client-api";
import { forgetTripInvitation, inviteAuthHref, readTripInvitation } from "@/lib/trip-invite-navigation";

export default function JoinTripPage() {
  const [token, setToken] = React.useState<string | null>();
  const [preview, setPreview] = React.useState<Awaited<ReturnType<typeof previewTripInvite>> | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const { data: profile } = useSessionProfile(Boolean(preview));
  const status = error instanceof ClientRequestError ? error.status : undefined;

  React.useEffect(() => {
    const load = () => setToken(readTripInvitation());
    load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, []);

  React.useEffect(() => {
    let active = true;
    setError(null); setPreview(null);
    if (token) previewTripInvite(token).then(data => { if (active) setPreview(data); }).catch(e => {
      if (active) setError(e instanceof Error ? e : new Error("Could not load the invitation."));
    });
    return () => { active = false; };
  }, [token, attempt]);

  async function accept() {
    if (!token || busy) return;
    setBusy(true);
    try {
      const { id } = await acceptTripInvite(token);
      forgetTripInvitation();
      window.location.replace(`/trips/${encodeURIComponent(id)}`);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Could not join the trip."));
      setBusy(false);
    }
  }

  async function switchAccount() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Try again.");
      window.location.assign(inviteAuthHref("/login"));
    } catch (e) { setError(e instanceof Error ? e : new Error("Could not sign out.")); setBusy(false); }
  }

  const incomplete = token === null;
  const signIn = status === 401;
  const onboarding = status === 428;
  return <main className="flex min-h-dvh items-center justify-center bg-paper p-4 sm:p-6">
    <article className="w-full max-w-md overflow-hidden rounded-2xl border border-rule bg-surface shadow-sm">
      <header className="bg-teal-950 bg-cover bg-center px-6 py-9 text-white"
        style={{ backgroundImage: 'linear-gradient(90deg,rgba(8,32,32,.93),rgba(8,32,32,.45)),url(/trips/alpine-lake.webp)' }}>
        <p className="flex items-center gap-2 text-sm font-medium"><Luggage className="size-4" /> LedgerKit Trips</p>
        <h1 className="mt-4 break-words text-3xl font-semibold tracking-tight">{preview?.tripName || "Trip invitation"}</h1>
      </header>
      <div className="space-y-4 p-6">
        {incomplete ? <><p>This invitation link is incomplete. Ask the trip owner to share a new link.</p><Link href="/trips" className="text-sm font-semibold text-teal-800">Open Trips</Link></> :
          signIn ? <><p>Sign in to your LedgerKit account to review and accept this invitation.</p>
            <div className="flex flex-wrap items-center gap-3"><a className="btn btn-primary" href={inviteAuthHref("/login")}>Sign in <ArrowRight className="size-4" /></a><a className="btn btn-secondary" href={inviteAuthHref("/register")}>Create account</a></div></> :
          onboarding ? <><p>Finish choosing your cards to continue to your trip invitation.</p><a className="btn btn-primary" href={inviteAuthHref("/onboarding/cards")}>Continue setup</a></> :
          error ? <><p role="alert" className="text-sm text-alert">{error.message}</p><div className="flex flex-wrap gap-2">
            {status === 403 || status === 409 ? <Button disabled={busy} onClick={switchAccount}>Switch account</Button> : null}
            {(!status || status >= 500) && <Button onClick={() => setAttempt(a => a + 1)}>Try again</Button>}
            <Link href="/trips" className="btn btn-secondary">Open Trips</Link></div></> :
          preview ? <>
            <p>Join as <strong className="break-words">{preview.memberName}</strong> to see the shared expenses, add purchases and settle your balance.</p>
            {profile && <p className="hint break-words">Joining with {profile.email}</p>}
            <div className="flex flex-wrap gap-2"><Button variant="primary" loading={busy} onClick={accept}>Join trip <ArrowRight className="size-4" /></Button>
              <Button variant="ghost" disabled={busy} onClick={switchAccount}>Switch account</Button></div>
          </> : <p role="status" className="flex items-center gap-2 text-sm text-ink-2"><Spinner />Checking invitation…</p>}
      </div>
    </article>
  </main>;
}
