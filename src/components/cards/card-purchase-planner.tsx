"use client";

import { useState } from "react";
import { Calculator, CreditCard, ExternalLink } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import { Field, Input, Panel, Select } from "@/components/ui/primitives";
import { RblXtraEstimator } from "./rbl-xtra-estimator";
import { CREDIT_CARD_RESEARCH, firstResearchUrl, type CreditCardResearch } from "@/data/credit-card-research";
import { CARD_OFFERS_REVIEWED_ON, offersForCard } from "@/data/card-offers";
import { formatMoney } from "@/lib/money";
import { describePurchaseOffer, purchaseEstimate, type PurchaseOffer } from "@/lib/rewards/purchase-estimate";

const cards = CREDIT_CARD_RESEARCH.filter(c => c.status === "Selectable");
const options = cards.map(c => ({ value: c.name, label: c.name, group: c.issuer }));

export function CardPurchasePlanner({ initialCard }: { initialCard?: string }) {
  const [name, setName] = useState<string | null>(() => cards.some(c => c.name === initialCard) ? initialCard! : null);
  const card = cards.find(c => c.name === name);
  return <div className="space-y-4">
    <div className="panel grid gap-3 bg-gradient-to-br from-brand-soft/80 to-surface p-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-4 sm:p-5">
      <span aria-hidden="true" className="hidden size-12 items-center justify-center rounded-2xl border border-brand/20 bg-surface text-brand sm:flex"><CreditCard className="size-6" /></span>
      <Field label="Credit card" htmlFor="rewards-card"><Combobox value={name} options={options} onChange={setName}
      id="rewards-card" ariaLabel="Credit card" placeholder="Search by card or bank" /></Field></div>
    {card && (card.name === "IndianOil XTRA RBL Bank Credit Card"
      ? <RblXtraEstimator />
      : <PurchaseForm key={card.name} card={card} />)}
  </div>;
}

function PurchaseForm({ card }: { card: CreditCardResearch }) {
  const reviewed = offersForCard(card.name);
  const choices = reviewed?.offers ?? [];
  const [tier, setTier] = useState(choices.length ? "0" : "custom");
  const [kind, setKind] = useState<PurchaseOffer["kind"]>("cashback");
  const [spend, setSpend] = useState("");
  const [rate, setRate] = useState("");
  const [block, setBlock] = useState("");
  const [value, setValue] = useState("");
  const [remaining, setRemaining] = useState("");
  const [priorSpend, setPriorSpend] = useState("0");
  const selected = tier === "custom" ? undefined : choices[Number(tier)];
  const offer: PurchaseOffer = selected ?? { label: "Your rate", kind, rate: Number(rate), ...(kind === "points" && { block: Number(block) }) };
  const conversion = offer.kind === "points" && offer.value == null && value !== "" ? Number(value) : offer.value;
  const result = (selected || rate !== "") && spend !== "" ? purchaseEstimate(Number(spend),
    { ...offer, value: conversion }, remaining === "" ? undefined : Number(remaining), Number(priorSpend)) : null;
  const unit = offer.unit ?? "points";
  const source = reviewed?.source ?? firstResearchUrl(card.officialSourceUrl);
  const perks = reviewed?.perks ?? [];
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
    <Panel title="Purchase estimate">
      <div className="space-y-4">
        <Field label="Earning rate" htmlFor="purchase-tier"><Select id="purchase-tier" value={tier} onChange={e => {
          setTier(e.target.value); setRemaining(""); setValue(""); setPriorSpend("0");
        }}>
          {choices.map((c, i) => <option key={i} value={i}>{c.label}</option>)}
          <option value="custom">Enter my issuer's rate</option>
        </Select></Field>
        {!selected && <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Reward type" htmlFor="purchase-kind"><Select id="purchase-kind" value={kind} onChange={e => {
            setKind(e.target.value as PurchaseOffer["kind"]); setRate(""); setRemaining(""); setValue("");
          }}><option value="cashback">Cashback</option><option value="points">Points or miles</option></Select></Field>
          <NumberField label={kind === "cashback" ? "Cashback (%)" : "Points per spend block"} value={rate} onChange={setRate} />
          {kind === "points" && <NumberField label="Spend block (₹)" value={block} onChange={setBlock} />}
        </div>}
        {selected && <p className="hint">{describePurchaseOffer(offer)}
          {offer.min != null && ` · Minimum purchase ₹${offer.min.toLocaleString("en-IN")}`}
          {offer.max != null && ` · Maximum purchase ₹${offer.max.toLocaleString("en-IN")}`}
          {offer.cap != null && ` · Cap ${offer.cap.toLocaleString("en-IN")} ${offer.kind === "cashback" ? "rupees" : unit}${offer.period ? " per " + offer.period : ""}`}</p>}
        <NumberField label="Eligible purchase amount (₹)" value={spend} onChange={setSpend} />
        {offer.milestones && <NumberField label={`Eligible spend earlier this ${offer.milestonePeriod ?? "period"} (₹)`} value={priorSpend} onChange={setPriorSpend} />}
        {offer.requiresHeadroom && <NumberField label={`Cap remaining (${offer.kind === "cashback" ? "₹" : unit})`} value={remaining} onChange={setRemaining} required />}
        {(!offer.requiresHeadroom || offer.kind === "points") && <details className="rounded-xl border border-rule px-3 py-2">
          <summary className="cursor-pointer py-1 text-sm font-medium">Cap and redemption value</summary>
          <div className="mt-2 grid gap-3 pb-1 sm:grid-cols-2">
            {!offer.requiresHeadroom && <NumberField label={`Cap remaining (${offer.kind === "cashback" ? "₹" : unit})`} value={remaining} onChange={setRemaining} />}
            {offer.kind === "points" && (offer.value == null
              ? <NumberField label="Redemption value per point (₹)" value={value} onChange={setValue} />
              : <p className="hint self-center">{formatMoney(offer.value * 100)} per reward unit at the selected redemption rate.</p>)}
          </div>
        </details>}
        <div aria-live="polite" className="rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft to-surface p-4 sm:p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-brand"><Calculator className="size-4" aria-hidden />Estimated {offer.kind === "cashback" ? "cashback" : unit}</p>
          {result ? <>
            <p className="figure mt-2 break-words text-[clamp(1.8rem,4vw,2.6rem)] leading-tight">{offer.kind === "cashback" ? formatMoney(result.valuePaise!) : result.units.toLocaleString("en-IN")}</p>
            {offer.kind === "points" && result.valuePaise != null && <p className="hint mt-1">{formatMoney(result.valuePaise)} redemption value</p>}
          </> : <p className="mt-1 text-sm">{offer.requiresHeadroom && remaining === "" ? "Enter the reward allowance left for this period." : spend && (selected || rate) ? "Check the amount and earning rate." : selected ? "Enter an eligible purchase amount." : "Enter your rate and an eligible purchase amount."}</p>}
        </div>
        <p className="hint">Use the eligible part of your purchase. Enter any cap left for this period after earlier spending.</p>
      </div>
    </Panel>
    <Panel title="Card benefits">
      {!!perks.length && <ul className="mb-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-2 marker:text-brand">{perks.map(p => <li key={p}>{p}</li>)}</ul>}
      {source && <a className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand hover:underline" href={source} target="_blank" rel="noreferrer">Open issuer terms <ExternalLink className="size-3" /></a>}
      {reviewed && <p className="hint mt-1">Checked <time dateTime={CARD_OFFERS_REVIEWED_ON}>23 Dec 2026</time></p>}
      <details className="mt-3" open={!reviewed || undefined}>
      <summary className="cursor-pointer text-sm font-medium">Catalogue notes{card.rewardResearchDate ? ` · ${card.rewardResearchDate}` : ""}</summary>
      <dl className="mt-3 space-y-3 text-sm">{[
        ["Earning", card.baseReward], ["Bonus categories", card.acceleratedRewards],
        ["Redemption", card.rewardPointValue], ["Limits", card.caps], ["Minimum purchase", card.minimumTransaction],
        ["Excluded spending", card.excludedCategories], ["Excluded merchants", card.excludedMerchants],
        ["Lounge access", card.loungeBenefits], ["Milestones", card.milestoneBenefits],
        ["Fuel surcharge", card.fuelSurchargeWaiver], ["Other benefits", card.otherBenefits],
        ["Joining fee", card.joiningFee], ["Annual fee", card.annualFee], ["Fee waiver", card.feeWaiverCondition],
        ["Foreign exchange", card.forexMarkup],
      ].filter(([, fact]) => fact).map(([label, fact]) => <div key={label}>
        <dt className="font-medium">{label}</dt><dd className="mt-0.5 text-ink-2">{fact}</dd>
      </div>)}</dl>
      </details>
    </Panel>
  </div>;
}

function NumberField({ label, value, onChange, required }: { label: string; value: string; onChange: (value: string) => void; required?: boolean }) {
  const id = "purchase-" + label.toLowerCase().replace(/[^a-z]+/g, "-");
  return <Field label={label} htmlFor={id}><Input id={id} required={required} type="number" min="0" step="any" inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} /></Field>;
}
