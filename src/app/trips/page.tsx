"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Compass, Luggage, Plus } from "lucide-react";
import { Button, Dialog, Field, Input, Spinner } from "@/components/ui/primitives";
import { DataLoadError } from "@/components/ui/data-load-error";
import { Avatar, TripLocation, TripMetric } from "@/components/trips/presentation";
import { useTrips, useTripWrite } from "@/lib/client-api";
import { formatMoney } from "@/lib/money";
import { newRequestId } from "@/lib/utils";

export default function TripsPage() {
  const trips = useTrips();
  const [creating, setCreating] = React.useState(false);
  const [archived, setArchived] = React.useState(false);
  const all = trips.data ?? [];
  const cards = all.filter(card => Boolean(card.trip.archivedAt) === archived);
  const spent = cards.reduce((sum, card) => sum + card.totalSpentPaise, 0);
  const share = cards.reduce((sum, card) => sum + card.selfSharePaise, 0);
  return (
    <div className="space-y-5">
      <header className="relative isolate overflow-hidden rounded-2xl bg-teal-950 text-white">
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: 'linear-gradient(90deg, rgba(8,32,32,.94), rgba(8,32,32,.69) 42%, rgba(8,32,32,.12)), url(/trips/alpine-lake.webp)' }} />
        <div className="max-w-lg px-6 py-8 sm:px-9 sm:py-10">
          <h1 className="flex items-center gap-3 text-4xl font-semibold tracking-tight">Trips <span className="rounded border border-white/40 px-1.5 py-0.5 text-[10px] font-semibold tracking-widest text-white">PRO</span></h1>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-white/90">Track group spending, split the bill and settle up with your travel companions.</p>
          <Button className="mt-5" onClick={() => setCreating(true)}><Plus className="size-4" />Create trip</Button>
        </div>
      </header>
      {all.length > 0 && <div role="group" aria-label="Trip status" className="inline-flex rounded-xl border border-rule bg-surface p-1">
        {[false, true].map(state => <button key={String(state)} type="button" aria-pressed={archived === state}
          onClick={() => setArchived(state)} className="rounded-lg px-4 py-2 text-sm font-semibold text-ink-2 aria-pressed:bg-teal-950 aria-pressed:text-white">
          {state ? "Archived" : "Active"} ({all.filter(card => Boolean(card.trip.archivedAt) === state).length})
        </button>)}
      </div>}
      {trips.isLoading ? <div role="status" aria-label="Loading trips" className="p-10 text-center"><Spinner /></div> : trips.error ? (
        <div className="panel"><DataLoadError title="Trips could not be loaded" error={trips.error} onRetry={trips.refetch} isRetrying={trips.isFetching} /></div>
      ) : cards.length === 0 ? (
        <section className="panel flex items-start gap-4 p-5 sm:p-7">
          <span className="rounded-xl bg-teal-50 p-3 text-teal-800"><Compass className="size-6" /></span>
          <div><h2 className="font-semibold">{archived ? "No archived trips" : all.length ? "No active trips" : "Your first trip"}</h2>
            <p className="hint mt-1">{archived ? "Trips you archive appear here." : "Create a trip to start logging shared expenses."}</p></div>
        </section>
      ) : (
        <>
          <section aria-label={archived ? "Across archived trips" : "Across active trips"} className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <TripMetric label="Group spending" value={formatMoney(spent)} />
            <TripMetric label="Your total share" value={formatMoney(share)} />
            <div className="hidden sm:block"><TripMetric label="Expenses recorded" value={String(cards.reduce((sum, card) => sum + card.expenseCount, 0))} /></div>
          </section>
          <section>
            <h2 className="mb-3 text-lg font-semibold">Your trips <span className="ml-1 text-sm font-normal text-ink-2">({cards.length})</span></h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {cards.map((card) => (
                <article key={card.trip.id} className="panel group min-w-0 transition-colors hover:border-teal-600">
                  <Link href={`/trips/${encodeURIComponent(card.trip.id)}`} className="block rounded-xl px-4 pt-4 sm:px-5 sm:pt-5">
                  <div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-start gap-3">
                    <span className="rounded-xl bg-teal-50 p-2.5 text-teal-800"><Luggage className="size-5" /></span>
                    <div className="min-w-0"><h3 className="mb-1.5 break-words font-semibold">{card.trip.name}</h3><div className="text-ink-2"><TripLocation trip={card.trip} /></div></div>
                  </div><ArrowUpRight className="size-4 shrink-0 text-ink-3 group-hover:text-teal-800" /></div>
                  <div className="mt-5 flex flex-wrap items-end justify-between gap-2 border-t border-rule pt-3"><div><p className="text-xs text-ink-2">Group spending</p><p className="figure text-xl">{formatMoney(card.totalSpentPaise)}</p></div>
                    <div className="flex items-center gap-2"><div className="flex -space-x-2">{card.members.map((m, i) => <Avatar key={m.id} member={m} index={i} />)}</div><span className="text-xs text-ink-2">{card.memberCount} {card.memberCount === 1 ? "member" : "members"}</span></div>
                  </div>
                  </Link>
                  <Link href={`/trips/${encodeURIComponent(card.trip.id)}#my-expenses`}
                    aria-label={`My expenses for ${card.trip.name}, your share ${formatMoney(card.selfSharePaise)}`}
                    className="mt-2 flex min-h-11 items-center justify-between gap-2 rounded-b-xl bg-teal-50/60 px-4 text-sm font-medium text-teal-900 hover:bg-teal-50 sm:px-5">
                    My expenses <span className="flex items-center gap-1.5"><span className="text-xs font-normal">Your share</span><span className="tnum">{formatMoney(card.selfSharePaise)}</span><ArrowUpRight aria-hidden="true" className="size-3.5" /></span>
                  </Link>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
      {creating && <CreateTrip onClose={() => setCreating(false)} />}
    </div>
  );
}

function CreateTrip({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const save = useTripWrite();
  const [start, setStart] = React.useState("");
  const lastSubmission = React.useRef<{ body: string; id: string } | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    try {
      const input = {
        name: value("name"), destination: value("destination"), startDate: start || null,
        endDate: value("end") || null, memberNames: value("members").split(",").map((s) => s.trim()).filter(Boolean),
      };
      const body = JSON.stringify(input);
      if (body !== lastSubmission.current?.body) {
        lastSubmission.current = { body, id: newRequestId() };
      }
      const { id } = await save.mutateAsync({ path: "", input: { ...input, requestId: lastSubmission.current.id } });
      onClose();
      router.push(`/trips/${id}`);
    } catch { /* The form displays the mutation error. */ }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !save.isPending) onClose(); }} title="Create a trip" description="You’re automatically added as the first member." footer={<>
    <Button variant="ghost" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button type="submit" form="create-trip" variant="primary" loading={save.isPending}>Create trip</Button></>}>
    <form id="create-trip" className="space-y-3.5" onSubmit={submit}>
      <Field label="Trip name" htmlFor="trip-name" required><Input id="trip-name" name="name" placeholder="Weekend in Goa" maxLength={80} required /></Field>
      <Field label="Destination" htmlFor="trip-destination"><Input id="trip-destination" name="destination" placeholder="City or region" maxLength={100} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start date" htmlFor="trip-start"><Input id="trip-start" name="start" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="End date" htmlFor="trip-end"><Input id="trip-end" name="end" type="date" min={start || undefined} /></Field>
      </div>
      <Field label="Travel companions" htmlFor="trip-members" hint="Separate names with commas. You can add people later."><Input id="trip-members" name="members" placeholder="Ananya, Rahul" /></Field>
      {save.error && <p role="alert" className="text-sm text-alert">{save.error.message}</p>}
    </form>
  </Dialog>;
}
