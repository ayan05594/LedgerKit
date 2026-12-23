"use client";

import * as Dropdown from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { Archive, ArchiveRestore, ArrowDownLeft, ArrowLeft, ArrowUpRight, ChevronRight, Ellipsis, LogOut, Plus, Share2, Sparkles, UserPlus } from "lucide-react";
import { Avatar, TripLocation } from "@/components/trips/presentation";
import { formatMoney } from "@/lib/money";
import type { Trip, TripMember } from "@/lib/trips";

export function TripBackLink() {
  return <Link href="/trips" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink"><ArrowLeft className="size-4" />All trips</Link>;
}

interface Props {
  trip: Trip;
  members: TripMember[];
  spent: number;
  share: number;
  net: number;
  billCount: number;
  directOwed: number;
  directDue: number;
  canSettle: boolean;
  settleLabel: string;
  settleAction: "pay" | "receive" | "plan";
  organizer: boolean;
  canLeave: boolean;
  archiving: boolean;
  archiveError?: string;
  onAdd: () => void;
  onSettle: () => void;
  onShare: () => void;
  onAddMember: () => void;
  onArchive: () => void;
  onLeave: () => void;
  onMyExpenses: () => void;
  onBalances: () => void;
}

const menuItem = "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm outline-none focus:bg-sunken data-[disabled]:opacity-50";

export function TripOverview({ trip, members, spent, share, net, billCount, directOwed, directDue, canSettle, settleLabel, settleAction, organizer, canLeave, archiving, archiveError,
  onAdd, onSettle, onShare, onAddMember, onArchive, onLeave, onMyExpenses, onBalances }: Props) {
  const archived = !!trip.archivedAt;
  const openBothWays = directOwed > 0 && directDue > 0;
  const SettleIcon = settleAction === "pay" ? ArrowUpRight : settleAction === "receive" ? ArrowDownLeft : Sparkles;
  return <>
    <div className="flex min-w-0 items-center gap-2">
      <TripBackLink />
      <div className="ml-auto flex items-center gap-1">
        {organizer && !archived && <button type="button" onClick={onShare} className="btn btn-ghost btn-sm min-h-11"><Share2 className="size-4" />Share trip</button>}
        {(organizer || canLeave) && <Dropdown.Root>
          <Dropdown.Trigger asChild><button type="button" aria-label="Trip options" className="btn btn-secondary btn-icon min-h-11 min-w-11"><Ellipsis className="size-4" /></button></Dropdown.Trigger>
          <Dropdown.Portal><Dropdown.Content align="end" sideOffset={6} collisionPadding={12} className="z-50 min-w-44 rounded-xl border border-rule bg-surface p-1 shadow-lg">
            {organizer && !archived && <Dropdown.Item className={menuItem} onSelect={onAddMember}><UserPlus className="size-4" />Add member</Dropdown.Item>}
            {organizer && <Dropdown.Item className={menuItem} disabled={archiving} onSelect={onArchive}>
              {archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}{archived ? "Restore trip" : "Archive trip"}
            </Dropdown.Item>}
            {canLeave && <Dropdown.Item className={menuItem + " text-alert"} onSelect={onLeave}><LogOut className="size-4" />Leave trip</Dropdown.Item>}
          </Dropdown.Content></Dropdown.Portal>
        </Dropdown.Root>}
      </div>
    </div>
    {archiveError && <p role="alert" className="rounded-lg bg-alert-soft px-3 py-2 text-sm text-alert">{archiveError}</p>}
    <header className="overflow-hidden rounded-2xl border border-rule bg-surface">
      <div className="relative isolate grid gap-6 bg-teal-950 bg-cover bg-center px-4 py-5 text-white sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:gap-8 sm:px-7 sm:py-7"
        style={{backgroundImage: 'linear-gradient(100deg,rgba(5,32,31,.95),rgba(9,49,46,.78) 55%,rgba(6,27,32,.66)), url(/trips/alpine-lake.webp)'}}>
        <div className="min-w-0">
          {archived && <p className="mb-2 inline-flex items-center gap-1.5 rounded bg-white/15 px-2 py-1 text-xs font-medium"><Archive className="size-3.5" />Archived · Read-only</p>}
          <h1 className="break-words text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{trip.name}</h1>
          <div className="mt-2 text-white/90"><TripLocation trip={trip} /></div>
          <button type="button" onClick={onBalances} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded text-xs font-medium text-white/95 hover:text-white" aria-label="View trip members and balances">
            <span className="flex -space-x-2">{members.slice(0, 3).map((member, i) => <Avatar key={member.id} member={member} index={i} />)}</span>
            {members.length} {members.length === 1 ? "member" : "members"}<ChevronRight className="size-3.5" />
          </button>
        </div>
        <div className="min-w-0 border-t border-white/20 pt-3 sm:max-w-72 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <p className="text-xs font-medium text-white/85">Group spending</p>
          <p className="figure mt-1 break-words text-3xl leading-tight sm:text-4xl">{formatMoney(spent)}</p>
          <p className="mt-1 text-xs text-white/80">{billCount} {billCount === 1 ? "expense" : "expenses"}</p>
        </div>
      </div>
      {!archived && <div className="grid grid-cols-2 gap-2 px-3 py-2.5 sm:flex sm:px-6 sm:py-3">
        <button type="button" onClick={onAdd} className="btn min-h-11 whitespace-normal bg-teal-800 px-2 text-white hover:bg-teal-900"><Plus className="size-4 shrink-0" />Add trip expense</button>
        <button type="button" onClick={onSettle} disabled={!canSettle} className="btn btn-secondary min-h-11 min-w-0 whitespace-normal px-2"><SettleIcon className="size-4 shrink-0 text-teal-800" /><span className="min-w-0 break-words leading-tight">{settleLabel}</span></button>
      </div>}
    </header>
    <div className="grid grid-cols-2 divide-x divide-rule rounded-xl border border-rule bg-surface">
      <button type="button" aria-label="View my expenses" onClick={onMyExpenses} className="min-w-0 rounded-l-xl px-3 py-3 text-left hover:bg-paper sm:px-5">
        <span className="flex items-center justify-between gap-1 text-xs text-ink-2">Your share<ArrowUpRight className="size-3.5 shrink-0" /></span>
        <span className="figure mt-1 block break-words text-lg sm:text-2xl">{formatMoney(share)}</span>
      </button>
      <button type="button" onClick={onBalances} aria-label="View balances" className="min-w-0 rounded-r-xl px-3 py-3 text-left hover:bg-paper sm:px-5">
        <span className="flex items-center justify-between gap-1 text-xs text-ink-2">{openBothWays || net < 0 ? "You owe" : net > 0 ? "You’re owed" : "Your balance"}<ArrowUpRight className="size-3.5 shrink-0" /></span>
        <span className={`figure mt-1 block break-words text-lg sm:text-2xl ${openBothWays || net < 0 ? "text-warn" : net > 0 ? "text-gain" : ""}`}>{formatMoney(openBothWays ? directOwed : Math.abs(net))}</span>
        {openBothWays && <span className="block break-words text-xs text-gain">To receive {formatMoney(directDue)}</span>}
      </button>
    </div>
  </>;
}
