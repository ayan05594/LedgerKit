"use client";

import * as React from "react";
import * as Tabs from "@radix-ui/react-tabs";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeftRight, ChartColumn, ChevronDown, CreditCard, Landmark, List, ReceiptText, Sparkles, UserPlus, Wallet } from "lucide-react";
import { Button, Dialog, Spinner } from "@/components/ui/primitives";
import { SettlementPlan } from "@/components/trips/smart-settle";
import { PayMemberDialog } from "@/components/trips/pay-member";
import { MemberDepartureDialog } from "@/components/trips/member-departure";
import { DataLoadError } from "@/components/ui/data-load-error";
import { SettlementReceiptDialog, TripExpenseDialog, TripExpensePaymentDialog, TripMemberDialog, TripPaymentContactDialog, TripSettlementDialog } from "@/components/trips/entry-dialogs";
import { ExpenseSheet } from "@/components/expenses/expense-sheet";
import { Avatar } from "@/components/trips/presentation";
import { TripBackLink, TripOverview } from "@/components/trips/trip-overview";
import { TripPersonalExpenses } from "@/components/trips/personal-expenses";
import { TripQuickAdd } from "@/components/trips/quick-add";
import { ShareTrip } from "@/components/trips/share-trip";
import { ClientRequestError, useArchiveTrip, useReference, useTrip, useTripSimplifyDebts, useTripWrite } from "@/lib/client-api";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/rewards/periods";
import { tripStats, type TripDetail, type TripSettlement, type TripExpense } from "@/lib/trips";

type Payment = Pick<TripSettlement, "fromMemberId" | "toMemberId" | "amountPaise">;
type DialogState = "expense" | "personal-expense" | "member" | "plan" | { payment?: Payment } | { pay: Payment } | { recordQuote: Payment } | null;
const views = [
  { label: "Activity", hash: "#activity", icon: List },
  { label: "My expenses", hash: "#my-expenses", icon: Wallet },
  { label: "Balances", hash: "#balances", icon: ArrowLeftRight },
  { label: "Insights", hash: "#insights", icon: ChartColumn },
] as const;
type TripView = typeof views[number]["label"];

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const query = useTrip(id);
  return <div className="space-y-4">
    {(!query.data || query.error) && <TripBackLink />}
    {query.error instanceof ClientRequestError && query.error.status === 404 ? <section className="panel space-y-2 p-5">
      <h1 className="font-semibold">Trip unavailable</h1>
      <p className="text-sm text-ink-2">Check your trip link or open a trip from your list. You can still find your own recorded purchases in Expenses.</p>
      <Link href="/expenses" className="inline-block text-sm font-semibold text-brand hover:underline">View my expenses</Link>
    </section> : query.error ? <div className="panel"><DataLoadError title="Trip could not be loaded" error={query.error} onRetry={query.refetch} isRetrying={query.isFetching} /></div> :
      query.data ? <TripLedger key={id + (query.data.trip.archivedAt ?? "")} detail={query.data} /> : <div className="p-10 text-center" role="status" aria-label="Loading trip"><Spinner /></div>}
  </div>;
}

function TripLedger({ detail }: { detail: TripDetail }) {
  const [view, setView] = React.useState<TripView>("Activity");
  const [dialog, setDialog] = React.useState<DialogState>(null);
  const [personalFiling, setPersonalFiling] = React.useState<TripExpense | null>(null);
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
  const simplified = detail.trip.simplifyDebts ?? true;
  const simplify = useTripSimplifyDebts(detail.trip.id);
  const directBalances = new Map(detail.members.map(m => [m.id, { owed: 0, due: 0 }]));
  if (!simplified) for (const p of stats.suggestions) {
    directBalances.get(p.fromMemberId)!.owed += p.amountPaise;
    directBalances.get(p.toMemberId)!.due += p.amountPaise;
  }
  const memberNames = new Map(detail.members.map(m => [m.id, m.name]));
  const self = stats.members.find(m => m.memberId === detail.members.find(member => member.isSelf)?.id);
  const net = self?.netPaise ?? 0;
  const netByMemberId = Object.fromEntries(stats.members.map(m => [m.memberId, m.netPaise]));
  const submit = (kind: "members" | "expenses" | "settlements", input: unknown) =>
    save.mutateAsync({ path: `/${encodeURIComponent(detail.trip.id)}/${kind}`, input });
  const close = () => { setDialog(null); quickAdd?.close(); };
  const organizer = detail.role !== "member";
  const selfId = self?.memberId;
  const direct = selfId ? directBalances.get(selfId) : undefined;
  function selectView(next: TripView) {
    setView(next);
    const hash = views.find(v => v.label === next)!.hash;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + hash);
  }
  const actionable = stats.suggestions.filter(p => organizer || p.fromMemberId === selfId || p.toMemberId === selfId);
  const outgoing = stats.suggestions.filter(p => p.fromMemberId === selfId);
  const incoming = stats.suggestions.filter(p => p.toMemberId === selfId);
  const payNow = outgoing.length === 1 ? outgoing[0] : undefined;
  const receiveNow = !outgoing.length && incoming.length === 1 ? incoming[0] : undefined;
  function openPay(payment: Payment) {
    setDialog({ pay: { ...payment, amountPaise: Math.min(payment.amountPaise, 2_147_483_647) } });
  }
  const quote = dialog && typeof dialog === "object" ? ("pay" in dialog ? dialog.pay : "recordQuote" in dialog ? dialog.recordQuote : undefined) : undefined;
  const payee = quote && detail.members.find(member => member.id === quote.toMemberId);
  const currentPayment = quote && stats.suggestions.find(p => p.fromMemberId === quote.fromMemberId && p.toMemberId === quote.toMemberId);
  const plan = <SettlementPlan simplified={simplified} suggestions={stats.suggestions} names={memberNames} selfId={selfId}
    organizer={organizer} onSelect={payment => setDialog({ payment })} onPay={openPay} />;

  React.useEffect(() => {
    function followShortcut() {
      const action = window.location.hash;
      const tab = views.find(v => v.hash === action);
      if (tab) {
        setView(tab.label);
        return;
      }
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
    <TripOverview trip={detail.trip} members={activeMembers} spent={stats.totalSpentPaise} share={self?.sharePaise ?? 0}
      net={net} billCount={stats.expenseCount} directOwed={direct?.owed ?? 0} directDue={direct?.due ?? 0}
      canSettle={stats.outstandingPaise > 0} organizer={organizer} canLeave={!archived && !!selfId}
      archiving={archive.isPending} archiveError={archive.error?.message} onAdd={() => setDialog("expense")}
      settleAction={payNow ? "pay" : receiveNow ? "receive" : "plan"} settleLabel={payNow ? `Pay ${formatMoney(Math.min(payNow.amountPaise, 2_147_483_647))}` : receiveNow ? "Record received" : "Settle up"}
      onSettle={() => payNow ? openPay(payNow) : setDialog(receiveNow ? { payment: receiveNow } : "plan")}
      onShare={() => setSharing(true)} onAddMember={() => setDialog("member")} onArchive={() => archive.mutate(!archived)}
      onLeave={() => { if (selfId) setDepartingId(selfId); }} onMyExpenses={() => selectView("My expenses")} onBalances={() => selectView("Balances")} />
    <Tabs.Root value={view} onValueChange={next => selectView(next as TripView)} className="min-w-0 space-y-4">
      <Tabs.List aria-label="Trip view" className="grid grid-cols-4 gap-0.5 rounded-xl border border-rule bg-sunken p-1 sm:flex sm:w-fit sm:gap-1">
        {views.map(({ label, icon: Icon }) => <Tabs.Trigger key={label} value={label}
          className="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-1 text-xs font-semibold text-ink-2 outline-offset-2 data-[state=active]:bg-surface data-[state=active]:text-brand data-[state=active]:shadow-sm sm:flex-row sm:gap-2 sm:px-4 sm:text-sm">
          <Icon className="size-4" aria-hidden />{label}
        </Tabs.Trigger>)}
      </Tabs.List>
      <Tabs.Content value="Activity"><TripActivity detail={detail} names={memberNames} /></Tabs.Content>
      <Tabs.Content value="My expenses">
        <TripPersonalExpenses detail={detail} onAddPersonalExpense={!archived ? () => setDialog("personal-expense") : undefined}
          onLinkExpense={!archived ? entry => {
            if (entry.paidByMemberId !== selfId || entry.expenseId) return;
            if (entry.payment) save.mutate({ path: expenseLinkPath(detail.trip.id, entry.id), input: {} });
            else setPersonalFiling(entry);
          } : undefined} />
        {save.error && save.variables?.path.endsWith("/link") && <p role="alert" className="mt-2 text-sm text-alert">{save.error.message}</p>}
      </Tabs.Content>
      <Tabs.Content value="Balances" className="grid items-start gap-4 lg:grid-cols-2">
      {!archived && <section className="panel min-w-0 p-4 sm:p-5"><h2 className="mb-2 flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-brand" />Smart settle</h2>
        <div className="mb-3 rounded-xl bg-paper px-3 py-2">
          <div className="flex min-h-10 items-center justify-between gap-3">
            <span className="text-sm font-semibold">Simplify debts</span>
            {organizer ? <button type="button" role="switch" aria-label="Simplify debts" aria-checked={simplified}
              disabled={simplify.isPending} onClick={() => simplify.mutate(!simplified)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg disabled:opacity-50">
              <span className={`flex h-6 w-11 items-center rounded-full px-0.5 ${simplified ? "justify-end bg-brand" : "justify-start bg-ink-2"}`}>
                <span className="size-5 rounded-full bg-on-brand shadow-sm" /></span>
            </button> : <span className="text-sm text-ink-2">{simplified ? "On" : "Off"}</span>}
          </div>
          {organizer && <p className="hint">Combine debts across members or keep each share with its original payer.</p>}
          {simplify.error && <p role="alert" className="mt-1 text-xs text-alert">{simplify.error.message}</p>}
        </div>
        {plan}
        {actionable.length > 0 && <Button variant="ghost" size="sm" onClick={() => setDialog({})}>Enter another payment</Button>}
      </section>}
      <section className="panel min-w-0 p-4 sm:p-5"><div className="mb-2 flex min-h-11 items-center justify-between gap-2"><h2 className="font-semibold">Member balances</h2>{canInvite && <Button size="sm" variant="ghost" onClick={() => setDialog("member")}><UserPlus className="size-4" />Add member</Button>}</div>
        {stats.members.map((balance, i) => {
          const member = detail.members.find(m => m.id === balance.memberId)!;
          const direct = directBalances.get(member.id)!;
          return <div key={member.id} className="flex items-center gap-2 border-b border-rule py-3 last:border-0">
            <Avatar member={member} index={i} /><div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold">{member.name}
                {member.departedAt ? <span className="ml-1.5 text-xs font-normal text-ink-2">Former member</span>
                  : member.isOrganizer && member.name !== "Trip organizer" && <span className="ml-1.5 text-xs font-normal text-ink-2">Organizer</span>}
              </p>
              <p className="text-xs text-ink-2">Paid {formatMoney(balance.paidPaise)} · Share {formatMoney(balance.sharePaise)}</p>
              <div className="flex flex-wrap gap-x-3">
                {!archived && !member.departedAt && (member.isSelf || (organizer && !member.linked)) &&
                  <button type="button" onClick={() => setContactId(member.id)} className="min-h-11 text-left text-xs font-semibold text-brand hover:underline"
                    aria-label={`${member.paymentContact ? "Edit" : "Add"} payment details for ${member.name}`}>
                    {member.paymentContact ? "Edit payment details" : "Add payment details"}
                  </button>}
                {canInvite && !member.isSelf && !member.departedAt && <button type="button"
                  className="min-h-11 text-left text-xs font-semibold text-ink-2 hover:underline"
                  aria-label={`Remove ${member.name} from trip`} onClick={() => setDepartingId(member.id)}>Remove member</button>}
              </div>
            </div>
            {direct.owed && direct.due ? <div className="text-right text-xs">
              <p>Owes {formatMoney(direct.owed)}</p><p className="mt-1 text-gain">Gets back {formatMoney(direct.due)}</p>
            </div> : <div className="text-right"><p className="text-xs text-ink-2">{balance.netPaise > 0 ? "Gets back" : balance.netPaise < 0 ? "Owes" : "Settled"}</p><p className={`tnum text-sm font-semibold ${balance.netPaise > 0 ? "text-gain" : ""}`}>{formatMoney(Math.abs(balance.netPaise))}</p></div>}
          </div>;
        })}
      </section>
      </Tabs.Content>
      <Tabs.Content value="Insights" className="grid items-start gap-4 md:grid-cols-[1.3fr_1fr]">
      <section className="panel min-w-0 p-5"><h2 className="font-semibold">Spending by category</h2>
        {stats.categories.length === 0 ? <p className="hint mt-3">Add a trip expense to see where the money went.</p> : stats.categories.map((c, i) => {
          const percent = c.amountPaise / stats.totalSpentPaise * 100;
          return <div className="mt-4" key={c.category}><div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm"><span>{c.category}</span><span className="tnum font-semibold">{formatMoney(c.amountPaise)} <span className="text-xs font-normal text-ink-2">({Math.round(percent)}%)</span></span></div>
            <div className="h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full" style={{ width: percent + "%", backgroundColor: ["var(--color-brand)", "var(--color-accent)", "var(--color-warn)", "var(--color-gain)"][i % 4] }} /></div></div>;
        })}
      </section>
      <section className="panel p-5"><h2 className="font-semibold">Trip statistics</h2><dl className="mt-2 divide-y divide-rule">
        {[["Expenses", stats.expenseCount], ["Average expense", formatMoney(stats.averageExpensePaise)], ["Payments recorded", formatMoney(stats.totalSettledPaise)], ["Left to settle", formatMoney(stats.outstandingPaise)]].map(([label, value]) =>
          <div key={label} className="flex justify-between gap-4 py-3 text-sm"><dt className="text-ink-2">{label}</dt><dd className="tnum font-semibold">{value}</dd></div>)}</dl></section>
      </Tabs.Content>
    </Tabs.Root>
    {!detail.trip.archivedAt && contactMember && <TripPaymentContactDialog key={contactMember.id} member={contactMember} onClose={() => setContactId(null)}
      onSave={input => save.mutateAsync({ path: `/${encodeURIComponent(detail.trip.id)}/members/${encodeURIComponent(contactMember.id)}/payment-contact`, input })} />}
    {!archived && departingMember && <MemberDepartureDialog key={departingMember.id} tripId={detail.trip.id}
      tripName={detail.trip.name} member={departingMember} netPaise={netByMemberId[departingMember.id]} directBalances={directBalances.get(departingMember.id)}
      hasPendingFiling={departingMember.isSelf && detail.expenses.some(e => e.paidByMemberId === departingMember.id && e.payment && !e.expenseId)}
      successors={departingMember.isSelf && organizer ? activeMembers.filter(m => m.linked && !m.isSelf && m.accessState !== "suspended") : undefined}
      onShare={() => { setDepartingId(null); setSharing(true); }}
      onActivity={() => { setDepartingId(null); selectView("Activity"); }}
      onClose={() => setDepartingId(null)} onSettle={() => { setDepartingId(null); selectView("Balances"); setDialog("plan"); }} />}
    {canInvite && sharing && <ShareTrip detail={detail} onClose={() => setSharing(false)} />}
    {canInvite && dialog === "member" && <TripMemberDialog members={activeMembers} onClose={close} onSave={input => submit("members", input)} />}
    {!archived && (dialog === "expense" || dialog === "personal-expense" || quickAdd?.open) && <TripExpenseDialog personalOnly={dialog === "personal-expense"} members={activeMembers} onClose={close} onSave={input => submit("expenses", input)} />}
    {!archived && personalFiling && <TripExpensePaymentDialog entry={personalFiling} onClose={() => setPersonalFiling(null)}
      onSave={payment => save.mutateAsync({ path: expenseLinkPath(detail.trip.id, personalFiling.id), input: { payment } })} />}
    {!archived && dialog === "plan" && <Dialog open title="Smart settle" description={detail.trip.name} onOpenChange={open => { if (!open) close(); }}
      footer={<Button onClick={close}>Close</Button>}>{plan}</Dialog>}
    {!archived && dialog && typeof dialog === "object" && "pay" in dialog && payee &&
      <PayMemberDialog key={payee.id} member={payee} amountPaise={dialog.pay.amountPaise} currentDuePaise={currentPayment?.amountPaise ?? 0}
        onClose={close} onRecord={() => setDialog({ recordQuote: dialog.pay })} />}
    {!archived && dialog && typeof dialog === "object" && "recordQuote" in dialog && (currentPayment ?
      <TripSettlementDialog members={activeMembers.filter(m => m.id === dialog.recordQuote.fromMemberId || m.id === dialog.recordQuote.toMemberId)}
        netByMemberId={netByMemberId} direct={[currentPayment]} participantId={selfId} initialFromMemberId={dialog.recordQuote.fromMemberId}
        initialToMemberId={dialog.recordQuote.toMemberId} initialAmountPaise={dialog.recordQuote.amountPaise} onClose={close} onSave={input => submit("settlements", input)} /> :
      <Dialog open title="Review this payment" description={detail.trip.name} onOpenChange={open => { if (!open) close(); }}
        footer={<><Button onClick={close}>Close</Button><Button variant="primary" onClick={() => { close(); selectView("Activity"); }}>View trip activity</Button></>}>
        <p className="text-sm text-ink-2">You opened a payment of <strong>{formatMoney(dialog.recordQuote.amountPaise)}</strong> to {payee?.name ?? "this member"}. There is no payment due to them in the current plan. Check the trip activity for a payment already recorded.</p>
      </Dialog>)}
    {!archived && dialog && typeof dialog === "object" && !("pay" in dialog) && !("recordQuote" in dialog) && <TripSettlementDialog members={activeMembers} netByMemberId={netByMemberId} direct={simplified ? undefined : stats.suggestions} participantId={organizer ? undefined : selfId} initialFromMemberId={dialog.payment?.fromMemberId} initialToMemberId={dialog.payment?.toMemberId} initialAmountPaise={dialog.payment?.amountPaise} onClose={close} onSave={input => submit("settlements", input)} />}
  </div>;
}

function expenseLinkPath(tripId: string, expenseId: string) {
  return `/${encodeURIComponent(tripId)}/expenses/${encodeURIComponent(expenseId)}/link`;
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

  const linkPath = (entry: TripExpense) => expenseLinkPath(detail.trip.id, entry.id);
  const entries: Array<TripExpense | TripSettlement> = [...detail.expenses, ...detail.settlements];
  entries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  return <section className="panel min-w-0 p-4 sm:p-5"><h2 className="mb-1 font-semibold">Trip activity</h2>
    {!entries.length && <p className="hint py-4">Add your first trip expense to start tracking everyone’s share.</p>}
    {entries.map(entry => "splits" in entry ? <details key={entry.id} id={`expense-${entry.id}`} className="group scroll-mt-16 border-b border-rule py-3 last:border-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="rounded-xl bg-brand-soft p-2 text-brand"><ReceiptText className="size-4" /></span>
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
    </details> : <div key={entry.id} className="flex items-center gap-3 border-b border-rule py-3 last:border-0"><span className="rounded-xl bg-accent-soft p-2 text-accent"><ArrowLeftRight className="size-4" /></span>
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
