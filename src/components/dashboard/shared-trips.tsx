"use client";

import Link from "next/link";
import { ArrowLeftRight, ArrowUpRight, Plus, Users } from "lucide-react";
import { useTrips } from "@/lib/client-api";
import { formatMoney } from "@/lib/money";
import { Button, Panel } from "@/components/ui/primitives";

export function SharedTrips() {
  const query = useTrips();
  const shared = (query.data ?? []).filter(trip => trip.shared && !trip.trip.archivedAt);
  if (query.error && !query.data) {
    return <Panel title="Shared trips"><div className="flex flex-wrap items-center justify-between gap-2">
      <span className="hint">Shared trips could not be loaded.</span>
      <Button size="sm" onClick={() => void query.refetch()} loading={query.isFetching}>Try again</Button>
    </div></Panel>;
  }
  if (!shared.length) return null;
  return (
    <Panel title="Shared trips" subtitle="Current balances across your group trips"
      action={<Link href="/trips" className="shrink-0 text-sm font-semibold text-teal-800">All trips <ArrowUpRight className="inline size-3.5" /></Link>}>
      <div className="divide-y divide-rule">
        {shared.slice(0, 3).map(card => {
          const href = `/trips/${encodeURIComponent(card.trip.id)}`;
          const net = card.selfNetPaise ?? 0;
          const toPay = card.selfToPayPaise ?? Math.max(0, -net);
          const toReceive = card.selfToReceivePaise ?? Math.max(0, net);
          return <article key={card.trip.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <Link href={href} className="flex items-center gap-2 break-words text-sm font-semibold hover:underline"><Users className="size-4 shrink-0 text-teal-700" />{card.trip.name}</Link>
              <p className="mt-1 break-words text-xs text-ink-2">{card.memberCount} members · {formatMoney(card.totalSpentPaise)} group spend</p>
              <Link href={href + "#my-expenses"} className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-teal-800 hover:underline">Your share {formatMoney(card.selfSharePaise)}<ArrowUpRight aria-hidden="true" className="size-3.5" /></Link>
              <p className="flex flex-wrap gap-x-3 text-sm font-medium">
                {toPay > 0 && <span className="text-warn">You owe {formatMoney(toPay)}</span>}
                {toReceive > 0 && <span className="text-gain">You’re owed {formatMoney(toReceive)}</span>}
                {!toPay && !toReceive && <span className="text-ink-2">You’re settled up</span>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={href + "#add-expense"} className="btn btn-secondary btn-sm"><Plus className="size-3.5" />Add expense</Link>
              {(toPay > 0 || toReceive > 0) && <Link href={href + "#smart-settle"} className="btn btn-primary btn-sm"><ArrowLeftRight className="size-3.5" />Settle up</Link>}
            </div>
          </article>;
        })}
      </div>
    </Panel>
  );
}
