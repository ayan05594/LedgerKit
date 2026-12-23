"use client";

import * as React from "react";
import { ChevronDown, Landmark, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import type { AccountBalance } from "@/lib/client-api";
import {
  useCreateAccount,
  useDeleteAccount,
  useReference,
  useResetAccount,
  useUpdateAccount,
} from "@/lib/client-api";
import { formatMoney, toPaise } from "@/lib/money";
import { formatDate, todayISO } from "@/lib/rewards/periods";
import {
  Button,
  Chip,
  Dialog,
  EmptyState,
  Field,
  Input,
  Panel,
  Select,
  Spinner,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { DataLoadError } from "@/components/ui/data-load-error";

export default function AccountsPage() {
  const {
    data: reference,
    error,
    isLoading,
    isFetching,
    refetch,
  } = useReference();
  const [editing, setEditing] = React.useState<AccountBalance | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [resetting, setResetting] = React.useState<AccountBalance | null>(null);
  const [expandedAccount, setExpandedAccount] = React.useState<string | null>(null);

  const balances = reference?.accountBalances ?? [];
  const includedAccounts = balances.filter(b => b.account.includeInTotals);
  const total = includedAccounts.reduce((sum, b) => sum + b.balancePaise, 0);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">
            Accounts
          </h1>
          <p className="hint mt-0.5">
            Balances include logged spending, transfers and card payments.
          </p>
        </div>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="size-3.5" />
          Add account
        </Button>
      </header>

      <div className="panel balance-summary p-5 sm:p-7">
        <p className="flex items-center gap-2 text-sm font-medium text-brand"><Wallet className="size-4" aria-hidden />Money on hand</p>
        <p className="figure mt-3 break-words text-3xl leading-none sm:text-5xl">
          {formatMoney(total)}
        </p>
        <p className="mt-2 text-[0.75rem] text-ink-3">
          Across {includedAccounts.length} {includedAccounts.length === 1 ? "account" : "accounts"}.
        </p>
      </div>

      {error ? (
        <Panel>
          <DataLoadError
            title="Accounts could not be loaded"
            error={error}
            onRetry={refetch}
            isRetrying={isFetching}
          />
        </Panel>
      ) : isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner className="size-5" />
        </div>
      ) : balances.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Landmark className="size-5" />}
            title="No accounts yet"
            body="Add the accounts you pay from so UPI spending has somewhere to land."
          />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {balances.map((row) => (
            <article key={row.account.id} className="panel min-w-0 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-[9px]"
                    style={{ backgroundColor: `color-mix(in srgb, ${row.account.colorHex} 16%, var(--color-surface))`, color: `color-mix(in srgb, ${row.account.colorHex} 35%, var(--color-ink))` }}
                  >
                    {row.account.kind === "cash" ? (
                      <Wallet className="size-4" />
                    ) : (
                      <Landmark className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[0.9375rem] font-medium">
                      {row.account.name}
                    </p>
                    <p className="text-[0.75rem] text-ink-3">
                      {row.account.bank || row.account.kind}
                      {row.account.last4 && ` ····${row.account.last4}`}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Reset ${row.account.name}`}
                    onClick={() => setResetting(row)}
                  >
                    Reset
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${row.account.name}`}
                    onClick={() => {
                      setEditing(row);
                      setDialogOpen(true);
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                </div>
              </div>

              <p
                className={cn(
                  "figure mt-3 text-[1.5rem] leading-none",
                  row.balancePaise < 0 && "text-alert",
                )}
              >
                {formatMoney(row.balancePaise)}
              </p>

              <button
                type="button"
                className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 border-t border-rule text-left text-sm font-medium text-ink-2 sm:hidden"
                aria-label={`Balance breakdown for ${row.account.name}`}
                aria-expanded={expandedAccount === row.account.id}
                aria-controls={`balance-details-${row.account.id}`}
                onClick={() => setExpandedAccount(current => current === row.account.id ? null : row.account.id)}
              >
                Balance breakdown
                <ChevronDown className={cn("size-4", expandedAccount === row.account.id && "rotate-180")} />
              </button>
              <dl id={`balance-details-${row.account.id}`} className={cn(
                "grid-cols-1 gap-x-4 gap-y-1.5 text-[0.75rem] sm:mt-3 sm:grid sm:grid-cols-2 sm:border-t sm:border-rule sm:pt-3",
                expandedAccount === row.account.id ? "grid" : "hidden",
              )}>
                <Row label="Opening" value={formatMoney(row.account.openingBalancePaise)} />
                <Row label="Spent" value={`−${formatMoney(row.spentPaise)}`} />
                <Row label="Refunds in" value={`+${formatMoney(row.refundedPaise)}`} />
                <Row label="Reimbursements" value={`+${formatMoney(row.reimbursementsPaise)}`} />
                <Row label="Sent to people" value={`−${formatMoney(row.sentPaise)}`} />
                <Row label="Received" value={`+${formatMoney(row.receivedPaise)}`} />
                <Row label="Card payments" value={`−${formatMoney(row.cardPaymentsPaise)}`} />
                <Row label="Since" value={formatDate(row.account.openingDate)} />
              </dl>

              {!row.account.includeInTotals && (
                <Chip tone="neutral" className="mt-3">
                  Excluded from the total above
                </Chip>
              )}
            </article>
          ))}
        </div>
      )}

      <AccountDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        account={editing}
      />
      {resetting && (
        <ResetAccountDialog row={resetting} onClose={() => setResetting(null)} />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-ink-3">{label}</dt>
      <dd className="font-medium tnum">{value}</dd>
    </div>
  );
}

function ResetAccountDialog({ row, onClose }: { row: AccountBalance; onClose: () => void }) {
  const reset = useResetAccount();
  const [balance, setBalance] = React.useState((row.balancePaise / 100).toFixed(2));
  const [resetSettings, setResetSettings] = React.useState(false);
  const targetBalancePaise = Math.round(Number(balance) * 100);
  const valid = /^-?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(balance.trim()) &&
    Number.isSafeInteger(targetBalancePaise);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || reset.isPending) return;
    reset.mutate(
      { id: row.account.id, targetBalancePaise, resetSettings },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => { if (!open && !reset.isPending) onClose(); }}
      title={`Reset ${row.account.name}`}
      description={`Current balance: ${formatMoney(row.balancePaise)}. LedgerKit adjusts the opening balance and keeps your transaction history.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={reset.isPending}>Cancel</Button>
          <Button variant="primary" type="submit" form="reset-account" disabled={!valid} loading={reset.isPending}>
            Save reset
          </Button>
        </>
      }
    >
      <form id="reset-account" className="space-y-4" onSubmit={submit}>
        <Field label="New current balance (₹)" htmlFor="reset-balance" hint="Enter 0 to zero the balance.">
          <Input id="reset-balance" inputMode="decimal" value={balance}
            onChange={(e) => setBalance(e.target.value)} required disabled={reset.isPending} />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={resetSettings} disabled={reset.isPending}
            onChange={(e) => setResetSettings(e.target.checked)} />
          <span>Also restore default account settings
            <span className="hint mt-1 block">
              Keep the account and bank names. Set the type to Savings, restore the default colour
              and sort order, include it in totals, and clear the last four digits, UPI handle and notes.
            </span>
          </span>
        </label>
      </form>
    </Dialog>
  );
}

function AccountDialog({
  open,
  onOpenChange,
  account,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  account: AccountBalance | null;
}) {
  const createAccount = useCreateAccount();
  const updateAccount = useUpdateAccount();
  const deleteAccount = useDeleteAccount();

  const [name, setName] = React.useState("");
  const [bank, setBank] = React.useState("");
  const [kind, setKind] = React.useState("savings");
  const [last4, setLast4] = React.useState("");
  const [balance, setBalance] = React.useState("");
  const [openingDate, setOpeningDate] = React.useState(todayISO());
  const [colorHex, setColorHex] = React.useState("#4B5563");

  React.useEffect(() => {
    if (!open) return;
    setName(account?.account.name ?? "");
    setBank(account?.account.bank ?? "");
    setKind(account?.account.kind ?? "savings");
    setLast4(account?.account.last4 ?? "");
    setBalance(
      account ? String(account.account.openingBalancePaise / 100) : "",
    );
    setOpeningDate(account?.account.openingDate ?? todayISO());
    setColorHex(account?.account.colorHex ?? "#4B5563");
  }, [open, account]);

  function save() {
    const payload = {
      name: name.trim() || "Account",
      bank: bank.trim(),
      kind,
      last4: last4.trim(),
      openingBalancePaise: toPaise(balance || "0"),
      openingDate,
      colorHex,
    };
    if (account) updateAccount.mutate({ id: account.account.id, ...payload });
    else createAccount.mutate(payload);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={account ? "Edit account" : "Add an account"}
      description="The opening balance is your starting point — everything logged after the date below adjusts it."
      footer={
        <>
          {account && (
            <Button
              variant="danger"
              className="order-last basis-full sm:order-none sm:mr-auto sm:basis-auto"
              onClick={() => {
                deleteAccount.mutate(account.account.id);
                onOpenChange(false);
              }}
            >
              <Trash2 className="size-3.5" />
              Delete
            </Button>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            {account ? "Save" : "Add account"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="HDFC Bank savings"
            />
          </Field>
          <Field label="Bank">
            <Input value={bank} onChange={(e) => setBank(e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Type">
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="savings">Savings</option>
              <option value="current">Current</option>
              <option value="wallet">Wallet</option>
              <option value="cash">Cash</option>
            </Select>
          </Field>
          <Field label="Last 4">
            <Input
              value={last4}
              onChange={(e) => setLast4(e.target.value)}
              maxLength={4}
              className="tnum"
            />
          </Field>
          <Field label="Colour">
            <Input
              type="color"
              value={colorHex}
              onChange={(e) => setColorHex(e.target.value)}
              className="h-[38px] p-1"
            />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Balance">
            <Input
              inputMode="decimal"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
              className="tnum"
              placeholder="0.00"
            />
          </Field>
          <Field label="As of" hint="Activity after this adjusts the balance">
            <Input
              type="date"
              value={openingDate}
              onChange={(e) => setOpeningDate(e.target.value)}
            />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
