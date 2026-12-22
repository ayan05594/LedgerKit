"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Link2, Send, Users } from "lucide-react";
import { Button, Field, Input, Select, Sheet } from "@/components/ui/primitives";
import { issueTripInvite, revokeTripInvite, setTripMemberAccess, useTripWrite } from "@/lib/client-api";
import type { TripDetail } from "@/lib/trips";
import { buildTripInviteUrl } from "@/lib/trip-invite-navigation";
import { newRequestId } from "@/lib/utils";

export function ShareTrip({ detail, onClose }: { detail: TripDetail; onClose: () => void }) {
  const activeMembers = detail.members.filter(m => !m.departedAt);
  const available = activeMembers.filter(m => !m.isSelf && !m.linked);
  const [chosenSeat, setSeat] = React.useState(available[0]?.id ?? "");
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [issued, setIssued] = React.useState<{ memberId: string; url: URL; expiresAt: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const [error, setError] = React.useState("");
  const [removingId, setRemovingId] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const newSeat = React.useRef<{ name: string; id: string } | null>(null);
  const cache = useQueryClient();
  const write = useTripWrite();
  const selected = available.find(m => m.id === chosenSeat);
  const seat = selected?.id ?? "";
  const invitation = issued && issued.memberId === seat && selected ? issued : null;
  const alreadyIssued = invitation || (selected?.inviteExpiresAt && Date.parse(selected.inviteExpiresAt) > Date.now());
  const title = invitation ? `Join ${detail.trip.name}` : "";

  async function issue(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      let id = seat;
      if (!id) {
        const trimmed = name.trim();
        if (!trimmed) throw new Error("Enter a companion’s name.");
        if (newSeat.current?.name !== trimmed) newSeat.current = { name: trimmed, id: newRequestId() };
        const added = await write.mutateAsync({ path: `/${detail.trip.id}/members`, input: { name: trimmed, requestId: newSeat.current.id } });
        id = added.id;
        setSeat(id);
      }
      const invite = await issueTripInvite(detail.trip.id, id, email.trim() || undefined);
      setIssued({ memberId: id, url: buildTripInviteUrl(invite.token), expiresAt: invite.expiresAt });
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create the invitation."); }
    finally { setBusy(false); }
  }

  const refresh = () => cache.invalidateQueries({ queryKey: ["trips", detail.trip.id] });
  async function revoke() {
    setBusy(true); setError(""); setNotice("");
    try {
      await revokeTripInvite(detail.trip.id, seat);
      setIssued(null); setNotice("Invitation revoked.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not revoke the link."); }
    finally { setBusy(false); }
  }

  async function copy() {
    if (!invitation) return;
    try {
      await navigator.clipboard.writeText(invitation.url.href);
      setNotice("Link copied.");
    } catch {
      input.current?.focus(); input.current?.select();
      setNotice("Select and copy the invitation link.");
    }
  }

  async function changeAccess(memberId: string, access: "remove" | "restore") {
    setBusy(true); setError(""); setNotice("");
    try {
      await setTripMemberAccess(detail.trip.id, memberId, access);
      setRemovingId(null);
      setNotice(access === "remove" ? "Sign-in access paused." : "Member access restored.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update access."); }
    finally { setBusy(false); }
  }

  async function share() {
    if (!invitation) return;
    try { await navigator.share({ title, url: invitation.url.href }); }
    catch (e) { if (!(e instanceof Error && e.name === "AbortError")) setNotice("Use Copy link to share this invitation."); }
  }

  return <Sheet open title="Share trip" description={detail.trip.name} width="460px" onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <form onSubmit={issue} className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl bg-teal-50 p-3.5 text-sm text-teal-900">
        <Users className="mt-0.5 size-4 shrink-0" /><p>Invite a companion to see trip activity, add expenses and settle their balance from their LedgerKit account.</p>
      </div>
      <Field label="Companion" htmlFor="invite-seat"><Select id="invite-seat" value={seat} disabled={busy} onChange={e => {
        setSeat(e.target.value); setName(""); setEmail(""); setError(""); setNotice(""); setIssued(null); newSeat.current = null;
      }}>
        {available.map(m => <option key={m.id} value={m.id}>{m.name}{m.inviteExpiresAt && Date.parse(m.inviteExpiresAt) > Date.now() ? " · Invitation active" : ""}</option>)}
        <option value="">Add a new companion</option>
      </Select></Field>
      {!seat && <Field label="Name" htmlFor="invite-name"><Input required maxLength={80} id="invite-name" disabled={busy} value={name} onChange={e => setName(e.target.value)} /></Field>}
      {!invitation && <>
        <Field label="Restrict to account email (optional)" htmlFor="invite-email" hint="Enter an existing LedgerKit account email, or leave blank to let the first signed-in person with the link claim the seat.">
          <Input type="email" maxLength={254} id="invite-email" autoComplete="off" disabled={busy} value={email} onChange={e => setEmail(e.target.value)} />
        </Field>
        {alreadyIssued && <p className="hint">Replacing the link expires the previous invitation.</p>}
        <Button type="submit" variant="primary" loading={busy}><Link2 className="size-4" />{alreadyIssued ? "Replace invitation link" : "Create invitation link"}</Button>
      </>}
    </form>
    {invitation && <section className="mt-4 space-y-3 rounded-xl border border-rule p-4">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-teal-800"><Check className="size-4" />Link ready for {selected?.name}</p>
      <Field label="Invitation link" htmlFor="trip-invite-link"><Input id="trip-invite-link" readOnly ref={input} value={invitation.url.href} onFocus={e => e.target.select()} /></Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={copy}><Copy className="size-4" />Copy link</Button>
        {typeof navigator.share === "function" && <Button type="button" onClick={share}><Send className="size-4" />Share link</Button>}
      </div>
      <p className="hint">Expires {new Date(invitation.expiresAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.</p>
      {["localhost", "127.0.0.1", "[::1]"].includes(invitation.url.hostname) && <p className="text-sm text-warn">This link opens on this computer. To invite someone on another device, use your deployed LedgerKit address.</p>}
    </section>}
    {alreadyIssued && <Button type="button" variant="ghost" className="mt-2 text-alert" disabled={busy} onClick={revoke}>Revoke invitation</Button>}
    {notice && <p role="status" className="mt-3 text-sm text-teal-800">{notice}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-alert">{error}</p>}
    <div className="mt-6 border-t border-rule pt-4"><h3 className="text-sm font-semibold">Trip members</h3>
      <ul className="mt-1 divide-y divide-rule">{activeMembers.map(m => <li key={m.id} className="py-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-words font-medium">{m.name}</span>
          <span className="text-xs text-ink-2">{m.isSelf ? "Owner" : m.accessState === "suspended" ? "Access paused" : m.linked ? "Joined" : m.inviteExpiresAt && Date.parse(m.inviteExpiresAt) > Date.now() ? "Invited" : "Trip member"}</span>
          {m.linked && !m.isSelf && (m.accessState === "suspended"
            ? <Button size="sm" disabled={busy} onClick={() => changeAccess(m.id, "restore")}>Restore access</Button>
            : <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemovingId(m.id)}>Pause access</Button>)}
        </div>
        {removingId === m.id && <div className="mt-2 rounded-lg bg-paper p-3">
          <p className="hint">Pause {m.name}’s sign-in access to this trip? They will still be a member and can be included in splits.</p>
          <div className="mt-2 flex gap-2"><Button type="button" variant="danger" size="sm" disabled={busy} onClick={() => changeAccess(m.id, "remove")}>Confirm pause</Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setRemovingId(null)}>Cancel</Button></div>
        </div>}
      </li>)}</ul>
    </div>
  </Sheet>;
}
