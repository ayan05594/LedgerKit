"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, ChevronDown, CreditCard, Landmark, Plus, ReceiptText, Sparkles, UserPlus } from "lucide-react";
import { Button, Dialog, Spinner } from "@/components/ui/primitives";
import { SettlementPlan } from "@/components/trips/smart-settle";
import { PayMemberDialog } from "@/components/trips/pay-member";
import { MemberDepartureDialog } from "@/components/trips/member-departure";
import { DataLoadError } from "@/components/ui/data-load-error";
import { SettlementReceiptDialog, TripExpenseDialog, TripExpensePaymentDialog, TripMemberDialog, TripPaymentContactDialog, TripSettlementDialog } from "@/components/trips/entry-dialogs";
import { ExpenseSheet } from "@/components/expenses/expense-sheet";
import { Avatar, TripLocation, TripMetric } from "@/components/trips/presentation";
import { TripQuickAdd } from "@/components/trips/quick-add";
import { ShareTrip } from "@/components/trips/share-trip";
import { Archive, ArchiveRestore, LogOut, Share2 } from "lucide-react";
import { ClientRequestError, useArchiveTrip, useReference, useTrip, useTripWrite } from "@/lib/client-api";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/rewards/periods";
import { tripStats, type TripDetail, type TripSettlement, type TripExpense } from "@/lib/trips";

type Payment = Pick<TripSettlement, "fromMemberId" | "toMemberId" | "amountPaise">;
type DialogState = "expense" | "member" | "plan" | { payment?: Payment } | { payMemberId: string } | null;
const views = ["Activity", "Balances", "Insights"] as const;

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const query = useTrip(id);
  return <div className="space-y-4">
    <Link href="/trips" className="inline-flex items-center gap-1.5 py-1 text-sm font-medium text-ink-2 hover:text-ink"><ArrowLeft className="size-4" />All trips</Link>
    {query.error instanceof ClientRequestError && query.error.status === 404 ? <section className="panel space-y-2 p-5">
      <h1 className="font-semibold">Trip unavailable</h1>
      <p className="text-sm text-ink-2">Check your trip link or open a trip from your list. You can still find your own recorded purchases in Expenses.</p>
      <Link href="/expenses" className="inline-block text-sm font-semibold text-teal-800 hover:underline">View my expenses</Link>
    </section> : query.error ? <div className="panel"><DataLoadError title="Trip could not be loaded" error={query.error} onRetry={query.refetch} isRetrying={query.isFetching} /></div> :
      query.data ? <TripLedger key={id + (query.data.trip.archivedAt ?? "")} detail={query.data} /> : <div className="p-10 text-center" role="status" aria-label="Loading trip"><Spinner /></div>}
  </div>;
}

function TripLedger({ detail }: { detail: TripDetail }) {
  const [view, setView] = React.useState<(typeof views)[number]>("Activity");
  const [dialog, setDialog] = React.useState<DialogState>(null);
  const quickAdd = React.useContext(TripQuickAdd);
  const [sharing, setSharing] = React.useState(false);
  const [contactId, setContactId] = React.useState<string | null>(null);
  const [departingId, setDepartingId] = React.useState<string | null>(null);
  const activeMembers = detail.members.filter(member => !member.departedAt);
  const departingMember = activeMembers.find(member => member.id === departingId);
  const contactMember = activeMembers.find(member => member.id === contactId &&
    (member.isSelf || (detail.role !== "member" && !member.linked)));
  const archived = Boolean(detail.trip.archivedAt);
  const archive = useArchiveTrip(detail.trip.id);
  const canInvite = detail.role !== "member" && !archived;
  const save = useTripWrite();
  const stats = tripStats(detail);
  const memberNames = new Map(detail.members.map(m => [m.id, m.name]));
  const self = stats.members.find(m => m.memberId === detail.members.find(member => member.isSelf)?.id);
  const net = self?.netPaise ?? 0;
  const netByMemberId = Object.fromEntries(stats.members.map(m => [m.memberId, m.netPaise]));
  const submit = (kind: "members" | "expenses" | "settlements", input: unknown) =>
    save.mutateAsync({ path: `/${encodeURIComponent(detail.trip.id)}/${kind}`, input });
  const close = () => { setDialog(null); quickAdd?.close(); };
  const organizer = detail.role !== "member";
  const selfId = self?.memberId;
  const actionable = stats.suggestions.filter(p => organizer || p.fromMemberId === selfId || p.toMemberId === selfId);
  const payee = dialog && typeof dialog === "object" && "payMemberId" in dialog
    ? detail.members.find(member => member.id === dialog.payMemberId) : undefined;
  const suggestedPayment = payee && stats.suggestions.find(p => p.fromMemberId === selfId && p.toMemberId === payee.id);
  const plan = <SettlementPlan suggestions={stats.suggestions} names={memberNames} selfId={selfId}
    organizer={organizer} onSelect={payment => setDialog({ payment })} onPay={p => setDialog({ payMemberId: p.toMemberId })} />;

  React.useEffect(() => {
    function followShortcut() {
      const action = window.location.hash;
      if (archived && (action === "#smart-settle" || action === "#add-expense")) {
        if (action === "#smart-settle") setView("Balances");
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
        return;
      }
      if (!archived && action === "#smart-settle") {
        setView("Balances");
        setDialog("plan");
      } else if (!archived && action === "#add-expense") {
        setDialog("expense");
      } else if (action.startsWith("#expense-")) {
        setView("Activity");
      }
    }
    followShortcut();
    window.addEventListener("hashchange", followShortcut);
    return () => window.removeEventListener("hashchange", followShortcut);
  }, [detail.trip.id, archived]);
  return <div className="space-y-4">
    <header className="overflow-hidden rounded-2xl bg-teal-950 bg-cover bg-center px-5 py-6 text-white sm:px-8 sm:py-8"
      style={{ backgroundImage: 'linear-gradient(90deg,rgba(8,32,32,.95),rgba(8,32,32,.7) 54%,rgba(8,32,32,.25)),url(/trips/alpine-lake.webp)' }}>
      <h1 className="break-words text-3xl font-semibold tracking-tight sm:text-4xl">{detail.trip.name}</h1>
      <div className="mt-2"><TripLocation trip={detail.trip} /></div>
      {archived && <p className="mt-3 text-sm font-medium text-white/90">Archived · Read-only</p>}
      <div className="mt-5 flex flex-wrap gap-2">
        {!archived && <Button onClick={() => setDialog("expense")}><Plus className="size-4" />Add trip expense</Button>}
        {canInvite && <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-white/50 bg-black/25 px-3 py-2 text-sm font-medium hover:bg-black/45" onClick={() => setSharing(true)}><Share2 className="size-4" />Share trip</button>}
        {!archived && <button className="inline-flex items-center gap-2 rounded-lg border border-white/50 bg-black/25 px-3 py-2 text-sm font-medium hover:bg-black/45 disabled:opacity-60" disabled={!stats.outstandingPaise}
          onClick={() => setDialog(actionable.length === 1 && actionable[0].fromMemberId !== selfId ? { payment: actionable[0] } : "plan")}><Sparkles className="size-4" />Smart settle</button>}
        {organizer && <button type="button" disabled={archive.isPending} onClick={() => archive.mutate(!archived)}
          className="inline-flex items-center gap-2 rounded-lg border border-white/50 bg-black/25 px-3 py-2 text-sm font-medium hover:bg-black/45 disabled:opacity-60">
          {archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}{archived ? "Restore trip" : "Archive trip"}
        </button>}
        {!archived && selfId && <button type="button" onClick={() => setDepartingId(selfId)}
          className="inline-flex items-center gap-2 rounded-lg border border-white/50 bg-black/25 px-3 py-2 text-sm font-medium hover:bg-black/45">
          <LogOut className="size-4" />Leave trip
        </button>}
      </div>
      {archive.error && <p role="alert" className="mt-3 text-sm">{archive.error.message}</p>}
    </header>
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
      <div className="col-span-2 sm:col-span-1"><TripMetric label="Group spending" value={formatMoney(stats.totalSpentPaise)} /></div>
      <TripMetric label="Your share" value={formatMoney(self?.sharePaise ?? 0)} />
      <TripMetric label={net > 0 ? "You’re owed" : net < 0 ? "You owe" : "Your balance"} value={formatMoney(Math.abs(net))} tone={net > 0 ? "text-gain" : net < 0 ? "text-warn" : ""} />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule">
      <div role="group" aria-label="Trip view" className="flex">
        {views.map(v => <button type="button" key={v} aria-pressed={view === v} onClick={() => setView(v)} className={`border-b-2 px-2.5 py-3 text-sm font-semibold sm:px-4 ${view === v ? "border-teal-700 text-teal-800" : "border-transparent text-ink-2"}`}>{v}</button>)}
      </div>
      {canInvite && <button className="inline-flex items-center gap-1.5 px-1 py-2 text-xs font-semibold text-teal-800" onClick={() => setDialog("member")}><UserPlus className="size-4" />Add member</button>}
    </div>
    {view === "Activity" && <TripActivity detail={detail} names={memberNames} />}
    {view === "Balances" && <div className="grid items-start gap-4 md:grid-cols-2">
      <section className="panel min-w-0 p-4 sm:p-5"><h2 className="mb-2 font-semibold">Member balances</h2>
        {stats.members.map((balance, i) => {
          const member = detail.members.find(m => m.id === balance.memberId)!;
          return <div key={member.id} className="flex items-center gap-2 border-b border-rule py-3 last:border-0">
            <Avatar member={member} index={i} /><div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold">{member.name}
                {member.departedAt ? <span className="ml-1.5 text-xs font-normal text-ink-2">Former member</span>
                  : member.isOrganizer && member.name !== "Trip organizer" && <span className="ml-1.5 text-xs font-normal text-ink-2">Organizer</span>}
              </p>
              <p className="text-xs text-ink-2">Paid {formatMoney(balance.paidPaise)} · Share {formatMoney(balance.sharePaise)}</p>
              <div className="flex flex-wrap gap-x-3">
                {!archived && !member.departedAt && (member.isSelf || (organizer && !member.linked)) &&
                  <button type="button" onClick={() => setContactId(member.id)} className="py-1.5 text-left text-xs font-semibold text-teal-800 hover:underline"
                    aria-label={`${member.paymentContact ? "Edit" : "Add"} payment details for ${member.name}`}>
                    {member.paymentContact ? "Edit payment details" : "Add payment details"}
                  </button>}
                {canInvite && !member.isSelf && !member.departedAt && <button type="button"
                  className="py-1.5 text-left text-xs font-semibold text-ink-2 hover:underline"
                  aria-label={`Remove ${member.name} from trip`} onClick={() => setDepartingId(member.id)}>Remove member</button>}
              </div>
            </div>
            <div className="text-right"><p className="text-xs text-ink-2">{balance.netPaise > 0 ? "Gets back" : balance.netPaise < 0 ? "Owes" : "Settled"}</p><p className={`tnum text-sm font-semibold ${balance.netPaise > 0 ? "text-gain" : ""}`}>{formatMoney(Math.abs(balance.netPaise))}</p></div>
          </div>;
        })}
      </section>
      {!archived && <section className="panel min-w-0 p-4 sm:p-5"><h2 className="mb-2 flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-teal-700" />Smart settle</h2>
        {plan}
        {actionable.length > 0 && <Button variant="ghost" size="sm" onClick={() => setDialog({})}>Enter another payment</Button>}
      </section>}
    </div>}
    {view === "Insights" && <div className="grid items-start gap-4 md:grid-cols-[1.3fr_1fr]">
      <section className="panel min-w-0 p-5"><h2 className="font-semibold">Spending by category</h2>
        {stats.categories.length === 0 ? <p className="hint mt-3">Add a trip expense to see where the money went.</p> : stats.categories.map((c, i) => {
          const percent = c.amountPaise / stats.totalSpentPaise * 100;
          return <div className="mt-4" key={c.category}><div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm"><span>{c.category}</span><span className="tnum font-semibold">{formatMoney(c.amountPaise)} <span className="text-xs font-normal text-ink-2">({Math.round(percent)}%)</span></span></div>
            <div className="h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full" style={{ width: percent + "%", backgroundColor: ["#167166","#d47945","#5c72a5","#9c6687"][i % 4] }} /></div></div>;
        })}
      </section>
      <section className="panel p-5"><h2 className="font-semibold">Trip statistics</h2><dl className="mt-2 divide-y divide-rule">
        {[["Expenses", stats.expenseCount], ["Average expense", formatMoney(stats.averageExpensePaise)], ["Payments recorded", formatMoney(stats.totalSettledPaise)], ["Left to settle", formatMoney(stats.outstandingPaise)]].map(([label, value]) =>
          <div key={label} className="flex justify-between gap-4 py-3 text-sm"><dt className="text-ink-2">{label}</dt><dd className="tnum font-semibold">{value}</dd></div>)}</dl></section>
    </div>}
    {!detail.trip.archivedAt && contactMember && <TripPaymentContactDialog key={contactMember.id} member={contactMember} onClose={() => setContactId(null)}
      onSave={input => save.mutateAsync({ path: `/${encodeURIComponent(detail.trip.id)}/members/${encodeURIComponent(contactMember.id)}/payment-contact`, input })} />}
    {!archived && departingMember && <MemberDepartureDialog key={departingMember.id} tripId={detail.trip.id}
      tripName={detail.trip.name} member={departingMember} netPaise={netByMemberId[departingMember.id]}
      hasPendingFiling={departingMember.isSelf && detail.expenses.some(e => e.paidByMemberId === departingMember.id && e.payment && !e.expenseId)}
      successors={departingMember.isSelf && organizer ? activeMembers.filter(m => m.linked && !m.isSelf && m.accessState !== "suspended") : undefined}
      onShare={() => { setDepartingId(null); setSharing(true); }}
      onActivity={() => { setDepartingId(null); setView("Activity"); }}
      onClose={() => setDepartingId(null)} onSettle={() => { setDepartingId(null); setView("Balances"); setDialog("plan"); }} />}
    {canInvite && sharing && <ShareTrip detail={detail} onClose={() => setSharing(false)} />}
    {canInvite && dialog === "member" && <TripMemberDialog members={activeMembers} onClose={close} onSave={input => submit("members", input)} />}
    {!archived && (dialog === "expense" || quickAdd?.open) && <TripExpenseDialog members={activeMembers} onClose={close} onSave={input => submit("expenses", input)} />}
    {!archived && dialog === "plan" && <Dialog open title="Smart settle" description={detail.trip.name} onOpenChange={open => { if (!open) close(); }}
      footer={<Button onClick={close}>Close</Button>}>{plan}</Dialog>}
    {!detail.trip.archivedAt && payee && <PayMemberDialog key={payee.id} member={payee} amountPaise={Math.min(suggestedPayment?.amountPaise ?? 0, 2_147_483_647)}
      onClose={close} onRecord={() => { if (suggestedPayment) setDialog({ payment: suggestedPayment }); }} />}
    {!archived && dialog && typeof dialog === "object" && !("payMemberId" in dialog) && <TripSettlementDialog members={activeMembers} netByMemberId={netByMemberId} participantId={organizer ? undefined : selfId} initialFromMemberId={dialog.payment?.fromMemberId} initialToMemberId={dialog.payment?.toMemberId} initialAmountPaise={dialog.payment?.amountPaise} onClose={close} onSave={input => submit("settlements", input)} />}
  </div>;
}

const splitLabels = { equal: "Equal split", exact: "Exact amounts", percent: "Percentage split", shares: "Weighted shares" };

function TripActivity({ detail, names }: { detail: TripDetail; names: Map<string, string> }) {
  const [reviewId, setReviewId] = React.useState<string | null>(null);
  const [filing, setFiling] = React.useState<TripExpense | null>(null);
  const [receipt, setReceipt] = React.useState<TripSettlement | null>(null);
  const save = useTripWrite();
  const hasPayments = detail.expenses.some(entry => entry.payment) || detail.settlements.some(s => s.receivedAccountId);
  const { data: reference } = useReference(hasPayments);
  const selfId = detail.members.find(member => member.isSelf)?.id;
  React.useEffect(() => {
    function openFromLink() {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target instanceof HTMLDetailsElement && target.id.startsWith("expense-")) {
        target.open = true;
        target.scrollIntoView({ block: "center" });
      }
    }
    openFromLink();
    window.addEventListener("hashchange", openFromLink);
    return () => window.removeEventListener("hashchange", openFromLink);
  }, [detail.trip.id]);

  function paymentSource(entry: TripExpense) {
    if (entry.payment?.accountId) {
      return reference?.accounts.find(a => a.id === entry.payment?.accountId)?.name ?? "Bank account";
    }
    return reference?.instruments.find(c => c.id === entry.payment?.instrumentId)?.name ?? "Card";
  }

  const linkPath = (entry: TripExpense) =>
    `/${encodeURIComponent(detail.trip.id)}/expenses/${encodeURIComponent(entry.id)}/link`;
  const entries: Array<TripExpense | TripSettlement> = [...detail.expenses, ...detail.settlements];
  entries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  return <section className="panel min-w-0 p-4 sm:p-5"><h2 className="mb-1 font-semibold">Trip activity</h2>
    {!entries.length && <p className="hint py-4">Add your first trip expense to start tracking everyone’s share.</p>}
    {entries.map(entry => "splits" in entry ? <details key={entry.id} id={`expense-${entry.id}`} className="group scroll-mt-16 border-b border-rule py-3 last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="rounded-xl bg-teal-50 p-2 text-teal-800"><ReceiptText className="size-4" /></span>
        <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{entry.title}</p><p className="mt-0.5 break-words text-xs text-ink-2">{formatDate(entry.occurredAt)} · Paid by {names.get(entry.paidByMemberId)}{entry.expenseId && ` · ${paymentSource(entry)}`}</p>
          {entry.payment && !entry.expenseId && <p className="mt-1 text-xs font-medium text-warn">Pending in Expenses</p>}
        </div>
        <span className="tnum text-sm font-semibold">{formatMoney(entry.amountPaise)}</span><ChevronDown className="size-3.5 shrink-0 text-ink-2 group-open:rotate-180" /></summary>
      <div className="mt-3 rounded-xl bg-paper px-3 py-2.5 text-sm sm:ml-11"><p className="mb-2 text-xs font-semibold text-ink-2">{entry.category} · {splitLabels[entry.splitMode]}</p>{entry.splits.map(s => <div key={s.memberId} className="flex justify-between gap-3 py-1"><span>{names.get(s.memberId)}</span><span className="tnum">{formatMoney(s.amountPaise)}</span></div>)}</div>
      {entry.paidByMemberId === selfId && (entry.expenseId || !detail.trip.archivedAt) && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 sm:ml-11">
        {entry.expenseId ? <>
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">{entry.payment?.instrumentId ? <CreditCard className="size-4" /> : <Landmark className="size-4" />}{paymentSource(entry)}</span>
          <Button size="sm" onClick={() => setReviewId(entry.expenseId ?? null)}>View expense</Button>
        </> : entry.payment ? <>
          <span className="text-xs text-warn">Expense filing pending</span>
          <Button size="sm" loading={save.isPending && save.variables?.path === linkPath(entry)}
            onClick={() => save.mutate({ path: linkPath(entry), input: {} })}>Retry filing</Button>
          {save.error && save.variables?.path === linkPath(entry) && <p className="w-full text-xs text-alert" role="alert">{save.error.message}</p>}
        </> : <Button size="sm" onClick={() => setFiling(entry)}>Record in Expenses</Button>}
      </div>}
    </details> : <div key={entry.id} className="flex items-center gap-3 border-b border-rule py-3 last:border-0"><span className="rounded-xl bg-indigo-50 p-2 text-indigo-700"><ArrowLeftRight className="size-4" /></span>
      <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{names.get(entry.fromMemberId)} paid {names.get(entry.toMemberId)}</p><p className="break-words text-xs text-ink-2">{formatDate(entry.occurredAt)} · Settlement{entry.note && ` · ${entry.note}`}</p>
        {entry.toMemberId === selfId && (entry.receivedAccountId ? <p className="mt-1 break-words text-xs text-gain">Credited to {reference?.accounts.find(a => a.id === entry.receivedAccountId)?.name ?? "your account"}</p>
          : !detail.trip.archivedAt && <Button size="sm" variant="ghost" onClick={() => setReceipt(entry)}>Add to account</Button>)}
      </div><span className="tnum text-sm font-semibold">{formatMoney(entry.amountPaise)}</span></div>)}
    {!detail.trip.archivedAt && receipt && <SettlementReceiptDialog amountPaise={receipt.amountPaise} onClose={() => setReceipt(null)}
      onSave={receivedAccountId => save.mutateAsync({ path: `/${encodeURIComponent(detail.trip.id)}/settlements/${encodeURIComponent(receipt.id)}/receipt`, input: { receivedAccountId } })} />}
    {reviewId && <ExpenseSheet expenseId={reviewId} open onOpenChange={open => { if (!open) setReviewId(null); }} />}
    {!detail.trip.archivedAt && filing && <TripExpensePaymentDialog entry={filing} onClose={() => setFiling(null)}
      onSave={payment => save.mutateAsync({ path: linkPath(filing), input: { payment } })} />}
  </section>;
}
