"use client";

import * as React from "react";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui/primitives";
import { Combobox } from "@/components/ui/combobox";
import { useCreatePaymentApp, useReference } from "@/lib/client-api";
import type { Account, PaymentApp } from "@/db/schema";
import type { TripPayment } from "@/lib/trips";

const tripCategorySlugs: Record<string, string> = {
  "Food & drink": "food", Stay: "hotels", Transport: "transport", Activities: "entertainment",
  Shopping: "shopping", Other: "other",
};
const fallbackCategories = Object.entries(tripCategorySlugs).map(([label, value]) => ({ label, value }));

interface CardFlag { key: string; label: string; default?: boolean }

type FundingMethod = PaymentApp["kind"] | "bank-upi" | undefined;
type SourceKind = Account["kind"] | "card";

function supportsSource(method: FundingMethod, source: SourceKind) {
  switch (method) {
    case "bank-upi":
    case "netbanking": return source === "savings" || source === "current";
    case "cash": return source === "cash";
    case "card": return source === "card" || source === "savings" || source === "current";
    case "upi":
    case "wallet": return source !== "cash";
    default: return true;
  }
}

function cardFlags(options: string | undefined): CardFlag[] {
  if (!options) return [];
  try {
    const flags = JSON.parse(options)?.flags;
    return Array.isArray(flags)
      ? flags.filter((flag): flag is CardFlag => typeof flag?.key === "string" && typeof flag?.label === "string")
      : [];
  } catch {
    return [];
  }
}

/** The selected source and category resolve against the same wallet as Expenses. */
export function useTripPaymentFields(enabled: boolean, tripCategory: string) {
  const id = React.useId();
  const reference = useReference();
  const createApp = useCreatePaymentApp();
  const [source, setSource] = React.useState("");
  const [selectedCategory, setCategory] = React.useState("");
  const [customChannel, setChannel] = React.useState<NonNullable<TripPayment["channel"]>>("offline");
  const [method, setMethod] = React.useState("");
  const [merchantSlug, setMerchant] = React.useState("");
  const [overrides, setOverrides] = React.useState<Record<string, boolean>>({});
  const [reward, setReward] = React.useState("");
  const data = reference.data;
  const selectedApp = data?.apps.find(app => method === `app:${app.id}`);
  const methodKind = method === "bank-upi" ? "bank-upi" : selectedApp?.kind;
  const bankOnly = methodKind === "bank-upi" || methodKind === "netbanking";
  const cashOnly = methodKind === "cash";
  const fixedChannel = methodKind === "bank-upi" || methodKind === "upi" ? "upi"
    : selectedApp?.kind === "netbanking" || selectedApp?.slug === "card-online" ? "online"
    : cashOnly || selectedApp?.slug === "card-pos" ? "offline" : null;
  const channel = fixedChannel ?? customChannel;
  const cards = supportsSource(methodKind, "card") ? data?.instruments.filter(card => !card.archived) ?? [] : [];
  const accounts = (data?.accounts ?? []).filter(a => !a.archived && supportsSource(methodKind, a.kind));
  const categories = data?.categories ?? [];
  const account = accounts.find(a => source === `account:${a.id}`);
  const card = cards.find(c => source === `card:${c.id}`);
  function changeMethod(value: string | null, kind: FundingMethod) {
    const sourceKind = card ? "card" : account?.kind;
    if (source && (!sourceKind || !supportsSource(kind, sourceKind))) {
      setSource("");
      setReward("");
      setOverrides({});
    }
    setMethod(value ?? "");
  }
  const categorySlug = selectedCategory || categories.find(c =>
    c.slug === tripCategorySlugs[tripCategory] || c.name.toLowerCase() === tripCategory.toLowerCase()
  )?.slug || tripCategorySlugs[tripCategory] || "";
  const category = categories.find(c => c.slug === categorySlug);
  const merchant = data?.merchants.find(m => m.slug === merchantSlug);
  const flags = cardFlags(card?.options);
  const manualReward = card?.rewardCoverage === "manual" && reward.trim() !== "";
  const rewardPaise = manualReward ? Math.round(Number(reward) * 100) : null;
  const rewardError = rewardPaise !== null && (!/^\d+(?:\.\d{0,2})?$/.test(reward) || rewardPaise > 2147483647);
  const methodReady = !createApp.isPending && (!method.startsWith("app:") || !!selectedApp);
  const payment: TripPayment | null = enabled && data && category && (account || card) && methodReady && !rewardError ? {
    accountId: account?.id ?? null,
    instrumentId: card?.id ?? null,
    categorySlug: category.slug,
    channel,
    paymentAppSlug: selectedApp?.slug ?? null,
    merchantSlug: merchant?.slug ?? null,
    merchantName: merchant?.name ?? "",
    flags: Object.fromEntries(flags.map(flag => [flag.key, overrides[flag.key] ?? !!flag.default])),
    rewardOverridePaise: rewardPaise,
  } : null;

  const categoryOptions = React.useMemo(() => {
    const all = data?.categories ?? [];
    const names = new Map(all.map(c => [c.slug, c.name]));
    const parents = new Set(all.map(c => c.parentSlug));
    return all.map(c => ({
      value: c.slug,
      label: c.name,
      group: c.parentSlug ? names.get(c.parentSlug) : parents.has(c.slug) ? c.name : undefined,
    }));
  }, [data?.categories]);
  const availableCategories = !enabled && !categoryOptions.length ? fallbackCategories : categoryOptions;
  const categoryField = (
    <Field label="Category" htmlFor={id + "-category"}>
      <Combobox id={id + "-category"} ariaLabel="Category" placeholder="Search categories"
        emptyLabel="No matching categories" options={availableCategories} disabled={!availableCategories.length}
        value={categorySlug} onChange={next => { if (next !== null) setCategory(next); }} />
    </Field>
  );

  const paymentFields = (
    <section className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5" aria-label="Personal expense payment">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-teal-900"><Wallet className="size-4" />Personal expense</h3>
      {!data ? (
        reference.isError
          ? <div role="alert" className="space-y-2 text-sm"><p>Your payment sources could not be loaded.</p><Button type="button" size="sm" onClick={() => void reference.refetch()} loading={reference.isFetching}>Try again</Button></div>
          : <p role="status" className="hint">Loading your accounts and cards…</p>
      ) : (
        <>
          <Field label="Payment method" htmlFor={id + "-method"}>
            <Combobox id={id + "-method"} ariaLabel="Payment method" value={method || null}
              placeholder="Choose a method or app" allowClear clearLabel="No method recorded"
              options={[
                { value: "bank-upi", label: "Normal UPI (bank account)", group: "UPI" },
                ...data.apps.map(app => ({ value: `app:${app.id}`, label: app.name, color: app.colorHex,
                  group: { upi: "UPI", card: "Card", netbanking: "Bank", wallet: "Wallets", cash: "Cash", other: "Other" }[app.kind] })),
              ]}
              onChange={value => changeMethod(value, value === "bank-upi" ? "bank-upi"
                : data.apps.find(app => value === `app:${app.id}`)?.kind)}
              createLabel="Add UPI app"
              onCreate={async name => {
                try {
                  const app = await createApp.mutateAsync({ name, kind: "upi" });
                  changeMethod(`app:${app.id}`, "upi");
                } catch { /* The mutation displays the error. */ }
              }} />
          </Field>
          {accounts.length > 0 || cards.length > 0 ? <Field label="Paid from" htmlFor={id + "-source"} hint="The full charge will appear in Expenses. Trips tracks each member’s share.">
            <Select id={id + "-source"} value={account || card ? source : ""} required onChange={e => {
              setSource(e.target.value);
              setReward("");
              setOverrides({});
            }}>
              <option value="">{bankOnly ? "Choose your bank account" : cashOnly ? "Choose your cash account" : "Choose an account or card"}</option>
              {accounts.length > 0 && <optgroup label={bankOnly ? "Bank accounts" : cashOnly ? "Cash accounts" : "Accounts"}>{accounts.map(a =>
                <option key={a.id} value={`account:${a.id}`}>{a.name}{a.last4 && ` ·· ${a.last4}`}</option>)}</optgroup>}
              {cards.length > 0 && <optgroup label="Cards">{cards.map(c =>
                <option key={c.id} value={`card:${c.id}`}>{c.shortName || c.name}{c.last4 && ` ·· ${c.last4}`}</option>)}</optgroup>}
            </Select>
          </Field> : <div className="space-y-2 text-sm">
            <p>{bankOnly ? "Add a bank account to record this payment." : cashOnly ? "Add a cash account to record this payment." : "Add an account or choose a card to record this payment."}</p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/accounts" target="_blank" rel="noreferrer" className="font-medium text-accent underline">Add an account</Link>
              {!cashOnly && !bankOnly && <Link href="/settings#my-cards" target="_blank" rel="noreferrer" className="font-medium text-accent underline">Choose cards</Link>}
              <Button size="sm" type="button" loading={reference.isFetching} onClick={() => void reference.refetch()}>Refresh</Button>
            </div>
          </div>}
          {(account || card) && !fixedChannel && (
            <Field label="Payment channel" htmlFor={id + "-channel"}>
              <Select id={id + "-channel"} value={channel} onChange={e => setChannel(e.target.value as typeof channel)}>
                <option value="offline">In store</option><option value="online">Online</option><option value="upi">UPI</option>
              </Select>
            </Field>
          )}
          {(account || card) && <details className="text-sm">
            <summary className="cursor-pointer py-1 font-medium text-teal-900">{card ? "Merchant and rewards" : "Merchant"}</summary>
            <div className="mt-2 space-y-3">
              <Field label="Merchant" htmlFor={id + "-merchant"}>
                <Select id={id + "-merchant"} value={merchantSlug} onChange={e => setMerchant(e.target.value)}>
                  <option value="">Optional</option>
                  {data.merchants.map(m => <option key={m.slug} value={m.slug}>{m.name}</option>)}
                </Select>
              </Field>
              {flags.map(flag => <label key={flag.key} className="flex items-center gap-2">
                <input type="checkbox" checked={overrides[flag.key] ?? !!flag.default}
                  onChange={e => setOverrides({ ...overrides, [flag.key]: e.target.checked })} />{flag.label}
              </label>)}
              {card?.rewardCoverage === "manual" && <Field label="Confirmed reward (₹)" htmlFor={id + "-reward"}
                hint="Optional. Enter the value confirmed by your issuer." error={rewardError ? "Enter a valid non-negative amount with up to two decimal places." : undefined}>
                <Input id={id + "-reward"} inputMode="decimal" placeholder="0.00" value={reward} onChange={e => setReward(e.target.value)} />
              </Field>}
            </div>
          </details>}
        </>
      )}
    </section>
  );
  // Keep the existing trip category spelling for historical category breakdowns.
  const selectedOption = availableCategories.find(c => c.value === categorySlug);
  const categoryName = selectedOption && (fallbackCategories.find(c => c.value === categorySlug)?.label ?? selectedOption.label);
  return { payment, categoryName: categoryName ?? "", categoryField, paymentFields };
}
