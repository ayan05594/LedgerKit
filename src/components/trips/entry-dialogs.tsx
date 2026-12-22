"use client";

import * as React from "react";
import { ArrowDownLeft } from "lucide-react";
import { Button, Field, Input, Segmented, Select, Sheet } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { newRequestId } from "@/lib/utils";
import { todayISO } from "@/lib/rewards/periods";
import { useTripPaymentFields } from "./payment-fields";
import {
  allocateTripSplits, type TripExpense, type TripExpenseDraft, type TripMember, type TripPayment,
  type TripSettlementDraft, type TripSplit, type TripSplitMode,
} from "@/lib/trips";

type Submission<T> = T & { requestId: string };
export type TripExpenseInput = Submission<TripExpenseDraft>;
export type TripSettlementInput = Submission<TripSettlementDraft>;
export type TripMemberInput = Submission<{ name: string }>;

interface EntryProps<T> {
  members: TripMember[];
  onClose: () => void;
  onSave: (input: Submission<T>) => Promise<unknown>;
}

function EntrySheet<T extends object>({
  title, description, submitLabel, onClose, onSave, draft, children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  draft: T | null;
  onClose: () => void;
  onSave: (input: Submission<T>) => Promise<unknown>;
  children: React.ReactNode;
}) {
  const formId = React.useId();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const submitting = React.useRef(false);
  const lastRequest = React.useRef<{ body: string; id: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const body = JSON.stringify(draft);
      if (lastRequest.current?.body !== body) {
        lastRequest.current = { body, id: newRequestId() };
      }
      await onSave({ ...draft, requestId: lastRequest.current.id });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Please try again.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <Sheet
      open title={title} description={description} width="510px"
      onOpenChange={(open) => { if (!open && !submitting.current) onClose(); }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form={formId} loading={saving} disabled={!draft}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} onChange={() => setError("")}>
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          {children}
        </fieldset>
        {error && <p role="alert" className="mt-3 rounded-lg bg-alert-soft p-3 text-sm text-alert">{error}</p>}
      </form>
    </Sheet>
  );
}

const modes: { value: TripSplitMode; label: string }[] = [
  { value: "equal", label: "Equal" }, { value: "exact", label: "Amounts" },
  { value: "percent", label: "Percent" }, { value: "shares", label: "Shares" },
];
const categories = ["Food & drink", "Stay", "Transport", "Activities", "Shopping", "Other"];
const maxAmountPaise = 2_147_483_647;

function hundredths(raw: string) {
  const value = raw.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return NaN;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function amountIssue(amount: string) {
  const paise = hundredths(amount);
  if (!(paise > 0)) return "Enter a positive amount with up to two decimal places.";
  if (paise > maxAmountPaise) return `Use an amount up to ${formatMoney(maxAmountPaise)}.`;
  return "";
}

function memberLabel(member: TripMember) {
  return member.isSelf ? "You" : member.name;
}

export function TripExpenseDialog({ members, onSave, onClose }: EntryProps<TripExpenseDraft>) {
  const [title, setTitle] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [category, setCategory] = React.useState(categories[0]);
  const [occurredAt, setDate] = React.useState(todayISO);
  const [payer, setPayer] = React.useState((members.find(member => member.isSelf) ?? members[0])?.id ?? "");
  const selfPaid = members.some(member => member.isSelf && member.id === payer);
  const ledger = useTripPaymentFields(selfPaid, category);
  const [mode, setMode] = React.useState<TripSplitMode>("equal");
  const [participants, setParticipants] = React.useState(() => members.map(member => member.id));
  const [entries, setEntries] = React.useState<Record<string, string>>({});
  const amountPaise = hundredths(amount);
  const amountError = amountIssue(amount);
  const included = members.filter(member => participants.includes(member.id));

  function shareText(id: string) {
    const saved = entries[mode + id];
    if (saved !== undefined) return saved;
    if (mode === "shares") return "1";
    if (mode === "percent") {
      const i = included.findIndex(member => member.id === id);
      const base = Math.floor(10000 / included.length);
      return String((base + Number(i < 10000 % included.length)) / 100);
    }
    return "";
  }

  const splits = included.map(member => {
    let value = 1;
    if (mode !== "equal") {
      const raw = shareText(member.id);
      value = mode === "shares" ? (/^\d+$/.test(raw) ? Number(raw) : NaN) : hundredths(raw);
    }
    return { memberId: member.id, value };
  });
  let preview: TripSplit[] = [];
  let splitError = "";
  if (!amountError) {
    try {
      preview = allocateTripSplits(amountPaise, mode, splits);
    } catch (cause) {
      splitError = cause instanceof Error ? cause.message : "Check the selected shares.";
    }
  }
  const draft: TripExpenseDraft | null = title.trim() && payer && occurredAt && !amountError && !splitError && (!selfPaid || ledger.payment)
    ? { title: title.trim(), category: selfPaid ? ledger.categoryName : category, occurredAt, paidByMemberId: payer,
      amountPaise, splitMode: mode, splits, ...(selfPaid && ledger.payment ? { payment: ledger.payment } : {}) }
    : null;

  return (
    <EntrySheet title="Add trip expense" description="Record who paid and how the group shared the cost."
      submitLabel="Save expense" onClose={onClose} onSave={onSave} draft={draft}>
      <Field label="Expense name" htmlFor="trip-expense-title">
        <Input id="trip-expense-title" value={title} onChange={e => setTitle(e.target.value)}
          placeholder="Dinner at the harbour" maxLength={120} required autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (₹)" htmlFor="trip-expense-total" error={amount ? amountError : undefined}>
          <Input id="trip-expense-total" inputMode="decimal" value={amount}
            onChange={e => setAmount(e.target.value)} placeholder="0.00" className="tnum" required />
        </Field>
        <Field label="Date" htmlFor="trip-expense-date">
          <Input id="trip-expense-date" type="date" required value={occurredAt} onChange={e => setDate(e.target.value)} />
        </Field>
        <Field label="Paid by" htmlFor="trip-expense-payer">
          <Select id="trip-expense-payer" value={payer} onChange={e => setPayer(e.target.value)} required>
            {members.map(member => <option key={member.id} value={member.id}>{memberLabel(member)}</option>)}
          </Select>
        </Field>
        {selfPaid ? ledger.categoryField : <Field label="Category" htmlFor="trip-expense-category">
          <Select id="trip-expense-category" value={category} onChange={e => setCategory(e.target.value)}>
            {categories.map(name => <option key={name}>{name}</option>)}
          </Select>
        </Field>}
      </div>
      {selfPaid && ledger.paymentFields}
      <fieldset className="min-w-0 border-t border-rule">
        <legend className="pr-3 text-sm font-semibold">Split between</legend>
        <Segmented fullWidth className="mt-3" ariaLabel="Split method" value={mode} onChange={setMode} options={modes} />
        <p className="hint my-3">
          {mode === "equal" && "Split equally among the selected members."}
          {mode === "exact" && "Enter each member’s portion in rupees."}
          {mode === "percent" && "Enter percentages that add up to 100%."}
          {mode === "shares" && "Assign shares. Two shares pay twice as much as one."}
        </p>
        <div className="divide-y divide-rule rounded-xl border border-rule px-3">
          {members.map(member => {
            const checked = participants.includes(member.id);
            const share = preview.find(split => split.memberId === member.id);
            return (
              <div key={member.id} className="flex min-h-12 items-center justify-between gap-2 py-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                  <input type="checkbox" checked={checked} className="size-4 shrink-0 accent-accent"
                    onChange={() => setParticipants(previous => checked
                      ? previous.filter(id => id !== member.id) : [...previous, member.id])} />
                  <span className="break-words">{memberLabel(member)}</span>
                </label>
                {checked && mode !== "equal" && (
                  <Input aria-label={`${memberLabel(member)} ${mode === "percent" ? "percentage" : mode === "shares" ? "shares" : "amount in rupees"}`}
                    inputMode={mode === "shares" ? "numeric" : "decimal"} className="w-[4.5rem] shrink-0 px-2 text-right tnum"
                    value={shareText(member.id)} placeholder="0" onChange={e => {
                      const value = e.target.value;
                      setEntries(previous => ({...previous, [mode + member.id]: value}));
                    }} />
                )}
                {share && <span className="text-right text-xs font-medium tnum text-ink-2">{formatMoney(share.amountPaise)}</span>}
              </div>
            );
          })}
        </div>
        {splitError && <p role="status" className="mt-2 text-xs text-alert">{splitError}</p>}
      </fieldset>
    </EntrySheet>
  );
}

export function TripExpensePaymentDialog({ entry, onSave, onClose }: {
  entry: TripExpense;
  onSave: (payment: TripPayment) => Promise<unknown>;
  onClose: () => void;
}) {
  const ledger = useTripPaymentFields(true, entry.category);
  return <EntrySheet title="Record in Expenses" description={`Create a personal expense for ${entry.title} (${formatMoney(entry.amountPaise)}). Use this if the charge is missing from Expenses.`}
    submitLabel="Record expense" draft={ledger.payment} onClose={onClose}
    onSave={async () => { if (ledger.payment) await onSave(ledger.payment); }}>
    {ledger.categoryField}
    {ledger.paymentFields}
  </EntrySheet>;
}

interface SettlementProps extends EntryProps<TripSettlementDraft> {
  netByMemberId: Readonly<Record<string, number>>;
  participantId?: string;
  initialFromMemberId?: string;
  initialToMemberId?: string;
  initialAmountPaise?: number;
}

export function TripSettlementDialog({
  members, netByMemberId, participantId, initialFromMemberId, initialToMemberId, initialAmountPaise, onSave, onClose,
}: SettlementProps) {
  const senders = members.filter(member => netByMemberId[member.id] < 0 &&
    (!participantId || netByMemberId[participantId] > 0 || member.id === participantId));
  const receivers = members.filter(member => netByMemberId[member.id] > 0 &&
    (!participantId || netByMemberId[participantId] < 0 || member.id === participantId));
  const [fromMemberId, setFrom] = React.useState(initialFromMemberId ?? senders[0]?.id ?? "");
  const [toMemberId, setTo] = React.useState(initialToMemberId ?? receivers[0]?.id ?? "");
  const [amount, setAmount] = React.useState(initialAmountPaise ? (Math.min(initialAmountPaise, maxAmountPaise) / 100).toFixed(2) : "");
  const [occurredAt, setDate] = React.useState(todayISO);
  const [note, setNote] = React.useState("");
  const from = senders.find(member => member.id === fromMemberId);
  const to = receivers.find(member => member.id === toMemberId);
  const outstanding = from && to ? Math.min(-netByMemberId[from.id], netByMemberId[to.id]) : 0;
  const limit = Math.min(outstanding, maxAmountPaise);
  const amountPaise = hundredths(amount);
  const amountError = amountIssue(amount) || (amountPaise > limit ? `Enter up to ${formatMoney(limit)} for this payment.` : "");
  const draft: TripSettlementDraft | null = from && to && occurredAt && !amountError
    ? { fromMemberId, toMemberId, amountPaise, occurredAt, note: note.trim() } : null;

  return (
    <EntrySheet title="Record a settlement" description="Log a payment that a trip member has already made."
      submitLabel="Record payment" onClose={onClose} onSave={onSave} draft={draft}>
      {!senders.length || !receivers.length ? (
        <p className="rounded-xl bg-gain-soft p-4 text-sm text-gain">{participantId ? "Your trip balance is settled." : "All trip balances are settled."}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Who paid?" htmlFor="trip-settle-from">
              <Select id="trip-settle-from" value={fromMemberId} onChange={e => setFrom(e.target.value)} required>
                {senders.map(member => <option key={member.id} value={member.id}>{memberLabel(member)}</option>)}
              </Select>
            </Field>
            <Field label="Received by" htmlFor="trip-settle-to">
              <Select id="trip-settle-to" value={toMemberId} onChange={e => setTo(e.target.value)} required>
                {receivers.map(member => <option key={member.id} value={member.id}>{memberLabel(member)}</option>)}
              </Select>
            </Field>
          </div>
          {outstanding > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gain-soft p-3">
              <div className="flex items-center gap-2 text-sm text-gain">
                <ArrowDownLeft className="size-4" aria-hidden="true" />
                <span>Outstanding <strong className="tnum">{formatMoney(outstanding)}</strong></span>
              </div>
              {limit === outstanding && (
                <Button type="button" size="sm" onClick={() => setAmount((limit / 100).toFixed(2))}>Use full amount</Button>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount paid (₹)" htmlFor="trip-settle-amount" error={amount ? amountError : undefined}>
              <Input id="trip-settle-amount" inputMode="decimal" value={amount} required placeholder="0.00"
                onChange={e => setAmount(e.target.value)} className="tnum" />
            </Field>
            <Field label="Payment date" htmlFor="trip-settle-date">
              <Input id="trip-settle-date" type="date" required value={occurredAt} onChange={e => setDate(e.target.value)} />
            </Field>
          </div>
          <Field label="Note (optional)" htmlFor="trip-settle-note">
            <Input id="trip-settle-note" value={note} onChange={e => setNote(e.target.value)}
              placeholder="e.g. Paid by UPI" maxLength={400} />
          </Field>
        </>
      )}
    </EntrySheet>
  );
}

export function TripMemberDialog({ members, onSave, onClose }: EntryProps<{ name: string }>) {
  const [name, setName] = React.useState("");
  const trimmed = name.trim();
  const duplicate = members.some(member => member.name.toLowerCase() === trimmed.toLowerCase());
  return (
    <EntrySheet title="Add a trip member" description="Include this person in future expense splits and settlements."
      submitLabel="Add member" draft={trimmed && !duplicate ? { name: trimmed } : null} onSave={onSave} onClose={onClose}>
      <Field label="Member name" htmlFor="trip-member-name" error={duplicate ? "This name is already on the trip." : undefined}>
        <Input id="trip-member-name" value={name} maxLength={80} required autoFocus
          onChange={e => setName(e.target.value)} placeholder="Name or nickname" />
      </Field>
    </EntrySheet>
  );
}
