"use client";

import * as React from "react";
import { ArrowDownLeft } from "lucide-react";
import { Button, Field, Input, Segmented, Select, Sheet } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { newRequestId } from "@/lib/utils";
import { todayISO } from "@/lib/rewards/periods";
import { useReference } from "@/lib/client-api";
import { useTripPaymentFields } from "./payment-fields";
import { tripPaymentContactSchema } from "@/lib/trip-payment-contact";
import {
  allocateTripSplits, settlementLimit, type TripSettlementSuggestion, type TripExpense, type TripExpenseDraft, type TripMember, type TripPayment,
  type TripPaymentContact, type TripSettlementDraft, type TripSplit, type TripSplitMode,
} from "@/lib/trips";

type Submission<T> = T & { requestId: string };
export type TripExpenseInput = Submission<TripExpenseDraft>;
export type TripSettlementInput = Submission<TripSettlementDraft>;
export type TripMemberInput = Submission<{ name: string; paymentContact?: TripPaymentContact }>;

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

export function TripExpenseDialog({ members, onSave, onClose, personalOnly = false }: EntryProps<TripExpenseDraft> & { personalOnly?: boolean }) {
  const [title, setTitle] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [occurredAt, setDate] = React.useState(todayISO);
  const self = members.find(member => member.isSelf);
  const [payerId, setPayer] = React.useState((self ?? (personalOnly ? undefined : members[0]))?.id ?? "");
  const payer = members.find(member => member.id === payerId);
  const selfPaid = !!payer?.isSelf;
  const [filing, setFiling] = React.useState<"ledger" | "trip">("ledger");
  const fileToLedger = selfPaid && filing === "ledger";
  const ledger = useTripPaymentFields(fileToLedger, "Food & drink");
  const [mode, setMode] = React.useState<TripSplitMode>("equal");
  const [participants, setParticipants] = React.useState(() => personalOnly ? (self ? [self.id] : []) : members.map(member => member.id));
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
  const draft: TripExpenseDraft | null = title.trim() && payer && occurredAt && ledger.categoryName && !amountError && !splitError && (!fileToLedger || ledger.payment)
    ? { title: title.trim(), category: ledger.categoryName, occurredAt, paidByMemberId: payer.id,
      amountPaise, splitMode: mode, splits, ...(selfPaid && ledger.payment ? { payment: ledger.payment } : {}) }
    : null;

  return (
    <EntrySheet title={personalOnly ? "Add my expense" : "Add trip expense"} description={personalOnly
      ? "You pay the full amount. This purchase appears in trip activity and creates no debt."
      : "Record who paid and how the group shared the cost."}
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
        {!personalOnly && <Field label="Paid by" htmlFor="trip-expense-payer">
          <Select id="trip-expense-payer" value={payer?.id ?? ""} onChange={e => setPayer(e.target.value)} required>
            {!payer && <option value="">Choose who paid</option>}
            {members.map(member => <option key={member.id} value={member.id}>{memberLabel(member)}</option>)}
          </Select>
        </Field>}
        {ledger.categoryField}
      </div>
      {selfPaid && <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-medium">Where to record it</legend>
        <Segmented fullWidth ariaLabel="Where to record this expense" value={filing} onChange={setFiling}
          options={[{ value: "ledger", label: "Trip + Expenses" }, { value: "trip", label: "Trip only" }]} />
        {filing === "trip" && <p className="hint mt-2">You can link an account or card later from My expenses.</p>}
      </fieldset>}
      {fileToLedger && ledger.paymentFields}
      {!personalOnly && <fieldset className="min-w-0 border-t border-rule">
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
      </fieldset>}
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
  direct?: TripSettlementSuggestion[];
  participantId?: string;
  initialFromMemberId?: string;
  initialToMemberId?: string;
  initialAmountPaise?: number;
}

function ReceivingAccount({ value, onChange, optional = false }: {
  value: string; onChange: (accountId: string) => void; optional?: boolean;
}) {
  const id = React.useId();
  const reference = useReference();
  const accounts = reference.data?.accounts.filter(a => !a.archived) ?? [];
  return <Field label="Received in account" htmlFor={id}
    hint={reference.isError ? undefined : "The selected account is credited on the payment date. Only you can see it."}>
    <Select id={id} value={value} onChange={e => onChange(e.target.value)} required={!optional}>
      <option value="">{optional ? "Trip balance only" : "Select your account"}</option>
      {accounts.map(a => <option key={a.id} value={a.id}>{a.name}{a.last4 ? ` ·· ${a.last4}` : ""}</option>)}
    </Select>
    {reference.isError ? <p className="hint mt-1" role="alert">Unable to load accounts. <button type="button"
      className="underline" onClick={() => void reference.refetch()}>Try again</button></p>
      : reference.isLoading ? <p className="hint mt-1" role="status">Loading accounts…</p>
      : !accounts.length && <p className="hint mt-1">Add an account in Accounts to track this receipt.</p>}
  </Field>;
}

export function SettlementReceiptDialog({ amountPaise, onClose, onSave }: {
  amountPaise: number; onClose: () => void; onSave: (accountId: string) => Promise<unknown>;
}) {
  const [accountId, setAccountId] = React.useState("");
  return <EntrySheet title="Credit a received settlement" description={`Choose where you received ${formatMoney(amountPaise)}.`}
    submitLabel="Credit account" onClose={onClose} draft={accountId ? { accountId } : null} onSave={v => onSave(v.accountId)}>
    <ReceivingAccount value={accountId} onChange={setAccountId} />
  </EntrySheet>;
}

export function TripSettlementDialog({
  members, netByMemberId, direct, participantId, initialFromMemberId, initialToMemberId, initialAmountPaise, onSave, onClose,
}: SettlementProps) {
  const payable = (from: string, to: string) => (!participantId || from === participantId || to === participantId) &&
    settlementLimit(from, to, netByMemberId, direct) > 0;
  const senders = members.filter(member => members.some(to => payable(member.id, to.id)));
  const [fromMemberId, setFrom] = React.useState(initialFromMemberId ?? senders[0]?.id ?? "");
  const receivers = members.filter(to => payable(fromMemberId, to.id));
  const [selectedTo, setTo] = React.useState(initialToMemberId ?? receivers[0]?.id ?? "");
  const toMemberId = receivers.some(to => to.id === selectedTo) ? selectedTo : receivers[0]?.id ?? "";
  const [amount, setAmount] = React.useState(initialAmountPaise ? (Math.min(initialAmountPaise, maxAmountPaise) / 100).toFixed(2) : "");
  const [occurredAt, setDate] = React.useState(todayISO);
  const [note, setNote] = React.useState("");
  const [receivedAccountId, setReceivedAccountId] = React.useState("");
  const from = senders.find(member => member.id === fromMemberId);
  const to = receivers.find(member => member.id === toMemberId);
  const outstanding = from && to ? settlementLimit(from.id, to.id, netByMemberId, direct) : 0;
  const limit = Math.min(outstanding, maxAmountPaise);
  const amountPaise = hundredths(amount);
  const amountError = amountIssue(amount) || (amountPaise > limit ? `Enter up to ${formatMoney(limit)} for this payment.` : "");
  const draft: TripSettlementDraft | null = from && to && occurredAt && !amountError
    ? { fromMemberId, toMemberId, amountPaise, occurredAt, note: note.trim(),
        ...(to.isSelf && receivedAccountId ? { receivedAccountId } : {}) } : null;

  return (
    <EntrySheet title="Record a settlement" description="Log a payment that a trip member has already made."
      submitLabel="Record payment" onClose={onClose} onSave={onSave} draft={draft}>
      {!senders.length ? (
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
          {to?.isSelf && <ReceivingAccount value={receivedAccountId} onChange={setReceivedAccountId} optional />}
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

function usePaymentContactForm(initial?: TripPaymentContact) {
  const id = React.useId();
  const [upiId, setUpiId] = React.useState(initial?.upiId ?? "");
  const [phone, setPhone] = React.useState(initial?.phone ?? "");
  const result = tripPaymentContactSchema.safeParse({ upiId, phone });
  const upiError = result.error?.issues.find(issue => issue.path[0] === "upiId")?.message;
  const phoneError = result.error?.issues.find(issue => issue.path[0] === "phone")?.message;
  const fields = <div className="space-y-3">
    <Field label="UPI ID (optional)" htmlFor={id + "-upi"} error={upiError}>
      <Input id={id + "-upi"} type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        autoComplete="off" maxLength={255} placeholder="name@bank" aria-invalid={!!upiError}
        value={upiId} onChange={event => setUpiId(event.target.value)} />
    </Field>
    <Field label="UPI-linked mobile number (optional)" htmlFor={id + "-phone"} error={phoneError}>
      <Input id={id + "-phone"} type="tel" autoComplete="off" maxLength={32} aria-invalid={!!phoneError}
        placeholder="10-digit mobile number" value={phone} onChange={event => setPhone(event.target.value)} />
    </Field>
    <p className="hint">Trip members can see these details when settling up.</p>
  </div>;
  return { fields, contact: result.data };
}

export function TripMemberDialog({ members, onSave, onClose }: EntryProps<{ name: string; paymentContact?: TripPaymentContact }>) {
  const [name, setName] = React.useState("");
  const { contact, fields } = usePaymentContactForm();
  const trimmed = name.trim();
  const duplicate = members.some(member => member.name.toLowerCase() === trimmed.toLowerCase());
  return (
    <EntrySheet title="Add a trip member" description="Include this person in future expense splits and settlements."
      submitLabel="Add member" draft={trimmed && !duplicate && contact ? { name: trimmed, paymentContact: contact } : null} onSave={onSave} onClose={onClose}>
      <Field label="Member name" htmlFor="trip-member-name" error={duplicate ? "This name is already on the trip." : undefined}>
        <Input id="trip-member-name" value={name} maxLength={80} required autoFocus
          onChange={e => setName(e.target.value)} placeholder="Name or nickname" />
      </Field>
      {fields}
    </EntrySheet>
  );
}

export function TripPaymentContactDialog({ member, onClose, onSave }: {
  member: TripMember;
  onClose: () => void;
  onSave: (input: { paymentContact: TripPaymentContact; previousContact: TripPaymentContact }) => Promise<unknown>;
}) {
  const [previousContact] = React.useState(member.paymentContact ?? {});
  const { contact, fields } = usePaymentContactForm(previousContact);
  const changed = contact && (contact.upiId !== previousContact.upiId || contact.phone !== previousContact.phone);
  return <EntrySheet title="Payment details" description={member.isSelf ? "Where trip members can pay you." : `Where trip members can pay ${member.name}.`}
    submitLabel="Save details" onClose={onClose} onSave={onSave} draft={changed ? { paymentContact: contact, previousContact } : null}>
    {fields}
  </EntrySheet>;
}
