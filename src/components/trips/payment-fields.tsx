"use client";

import * as React from "react";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { Button, Field, Input, Select } from "@/components/ui/primitives";
import { useReference } from "@/lib/client-api";
import type { TripPayment } from "@/lib/trips";

const tripCategorySlugs: Record<string, string> = {
  "Food & drink": "food", Stay: "hotels", Transport: "transport", Activities: "entertainment",
  Shopping: "shopping", Other: "other",
};

interface CardFlag { key: string; label: string; default?: boolean }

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
  const reference = useReference(enabled);
  const [source, setSource] = React.useState("");
  const [selectedCategory, setCategory] = React.useState("");
  const [channel, setChannel] = React.useState<NonNullable<TripPayment["channel"]>>("offline");
  const [paymentAppSlug, setApp] = React.useState("");
  const [merchantSlug, setMerchant] = React.useState("");
  const [overrides, setOverrides] = React.useState<Record<string, boolean>>({});
  const [reward, setReward] = React.useState("");
  const data = reference.data;
  const cards = data?.instruments.filter(card => !card.archived) ?? [];
  const accounts = data?.accounts ?? [];
  const categories = data?.categories ?? [];
  const account = accounts.find(a => source === `account:${a.id}`);
  const card = cards.find(c => source === `card:${c.id}`);
  const categorySlug = selectedCategory || categories.find(c =>
    c.slug === tripCategorySlugs[tripCategory] || c.name.toLowerCase() === tripCategory.toLowerCase()
  )?.slug || "";
  const category = categories.find(c => c.slug === categorySlug);
  const merchant = data?.merchants.find(m => m.slug === merchantSlug);
  const flags = cardFlags(card?.options);
  const manualReward = card?.rewardCoverage === "manual" && reward.trim() !== "";
  const rewardPaise = manualReward ? Math.round(Number(reward) * 100) : null;
  const rewardError = rewardPaise !== null && (!/^\d+(?:\.\d{0,2})?$/.test(reward) || rewardPaise > 2147483647);
  const payment: TripPayment | null = enabled && data && category && (account || card) && !rewardError ? {
    accountId: account?.id ?? null,
    instrumentId: card?.id ?? null,
    categorySlug: category.slug,
    channel,
    paymentAppSlug: paymentAppSlug || null,
    merchantSlug: merchant?.slug ?? null,
    merchantName: merchant?.name ?? "",
    flags: Object.fromEntries(flags.map(flag => [flag.key, overrides[flag.key] ?? !!flag.default])),
    rewardOverridePaise: rewardPaise,
  } : null;

  const categoryField = (
    <Field label="Category" htmlFor={id + "-category"}>
      <Select id={id + "-category"} value={category?.slug ?? ""} disabled={!categories.length}
        onChange={e => setCategory(e.target.value)} required>
        <option value="">Choose category</option>
        {categories.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}
      </Select>
    </Field>
  );

  const paymentFields = (
    <section className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3.5" aria-label="Personal expense payment">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-teal-900"><Wallet className="size-4" />Personal expense</h3>
      {!data ? (
        reference.isError
          ? <div role="alert" className="space-y-2 text-sm"><p>Your payment sources could not be loaded.</p><Button type="button" size="sm" onClick={() => void reference.refetch()} loading={reference.isFetching}>Try again</Button></div>
          : <p role="status" className="hint">Loading your accounts and cards…</p>
      ) : !accounts.length && !cards.length ? (
        <div className="space-y-2 text-sm">
          <p>Add a payment source to record your charge in Expenses.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/accounts" target="_blank" rel="noreferrer" className="font-medium text-accent underline">Add an account</Link>
            <Link href="/settings#my-cards" target="_blank" rel="noreferrer" className="font-medium text-accent underline">Choose cards</Link>
            <Button size="sm" type="button" loading={reference.isFetching} onClick={() => void reference.refetch()}>Refresh</Button>
          </div>
        </div>
      ) : (
        <>
          <Field label="Paid from" htmlFor={id + "-source"} hint="The full charge will appear in Expenses. Trips tracks each member’s share.">
            <Select id={id + "-source"} value={source} required onChange={e => {
              setSource(e.target.value);
              setReward("");
              setOverrides({});
            }}>
              <option value="">Choose an account or card</option>
              {accounts.length > 0 && <optgroup label="Bank accounts and wallets">{accounts.map(a =>
                <option key={a.id} value={`account:${a.id}`}>{a.name}{a.last4 && ` ·· ${a.last4}`}</option>)}</optgroup>}
              {cards.length > 0 && <optgroup label="Cards">{cards.map(c =>
                <option key={c.id} value={`card:${c.id}`}>{c.shortName || c.name}{c.last4 && ` ·· ${c.last4}`}</option>)}</optgroup>}
            </Select>
          </Field>
          {(account || card) && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Payment channel" htmlFor={id + "-channel"}>
                <Select id={id + "-channel"} value={channel} onChange={e => setChannel(e.target.value as typeof channel)}>
                  <option value="offline">In store</option><option value="online">Online</option><option value="upi">UPI</option>
                </Select>
              </Field>
              <Field label="Payment app" htmlFor={id + "-app"}>
                <Select id={id + "-app"} value={paymentAppSlug} onChange={e => {
                  setApp(e.target.value);
                  if (data.apps.find(app => app.slug === e.target.value)?.kind === "upi") setChannel("upi");
                }}>
                  <option value="">Optional</option>
                  {data.apps.map(a => <option key={a.slug} value={a.slug}>{a.name}</option>)}
                </Select>
              </Field>
            </div>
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
  const categoryName = Object.keys(tripCategorySlugs).find(name => tripCategorySlugs[name] === category?.slug)
    ?? category?.name ?? "";
  return { payment, categoryName, categoryField, paymentFields };
}
