"use client";

import { useId, useState } from "react";
import { Field, Input, Panel, Select } from "@/components/ui/primitives";
import { RBL_XTRA_PRODUCT, RBL_XTRA_RESEARCH, RBL_XTRA_TERMS } from "@/data/rbl-xtra";
import { formatMoney } from "@/lib/money";
import { estimateRblXtra, type RblPurchase } from "@/lib/rewards/rbl-xtra-estimate";

export function RblXtraEstimator() {
  const id = useId();
  const [purchase, setPurchase] = useState<RblPurchase>("listed");
  const [amount, setAmount] = useState("");
  const [usedPoints, setUsedPoints] = useState("");
  const [usedWaiver, setUsedWaiver] = useState("");
  const [quarter, setQuarter] = useState("");
  const [year, setYear] = useState("");
  const [welcome, setWelcome] = useState(false);
  const [upi, setUpi] = useState(false);
  const fuel = ["listed", "unlisted", "otherFuel"].includes(purchase);
  const money = (value: string) => value.trim() === "" ? 0 :
    /^\d{1,9}(\.\d{1,2})?$/.test(value.trim()) ? Math.round(Number(value) * 100) : NaN;
  const amountPaise = money(amount);
  const points = purchase === "listed" && usedPoints ? Number(usedPoints) : 0;
  const waiver = fuel ? money(usedWaiver) : 0;
  const valid = [amountPaise, waiver, money(quarter), money(year)].every(Number.isFinite)
    && Number.isInteger(points) && points >= 0 && points <= 2_000 && waiver <= 20_000;
  const result = valid && amountPaise > 0 ? estimateRblXtra({ purchase, amountPaise,
    monthlyPointsUsed: points, monthlyWaiverUsedPaise: waiver, quarterSpendBeforePaise: money(quarter),
    yearSpendBeforePaise: money(year), welcomeEligible: welcome, smallOfflineUpi: upi }) : null;
  return <Panel><div className="space-y-4">
    <h2 className="text-xl font-semibold tracking-tight">Estimate Fuel Points</h2>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Purchase" htmlFor={id + "-purchase"}><Select id={id + "-purchase"} value={purchase} onChange={e => setPurchase(e.target.value as RblPurchase)}>
        <option value="listed">Fuel at a listed IndianOil terminal</option>
        <option value="unlisted">Fuel at an unlisted IndianOil terminal</option>
        <option value="otherFuel">Fuel at another brand</option>
        <option value="retail">Other eligible retail purchase</option>
        <option value="excluded">Excluded transaction</option>
      </Select></Field>
      <Field label="Purchase amount (₹)" htmlFor={id + "-amount"} hint={fuel ? "Enter fuel cost before surcharge." : undefined}>
        <Input id={id + "-amount"} value={amount} inputMode="decimal" placeholder="0.00" onChange={e => setAmount(e.target.value)} />
      </Field>
    </div>
    <details className="rounded-xl border border-rule bg-sunken/40 p-3 sm:p-4">
      <summary className="cursor-pointer text-sm font-medium">Prior spend, caps and eligibility</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {purchase === "listed" && <Field label="Fuel points already earned this month" htmlFor={id + "-points"}><Input id={id + "-points"} type="number" min="0" max="2000" value={usedPoints} placeholder="0" onChange={e => setUsedPoints(e.target.value)} /></Field>}
        {fuel && <Field label="Surcharge already waived this month (₹)" htmlFor={id + "-waiver"}><Input id={id + "-waiver"} inputMode="decimal" value={usedWaiver} placeholder="0" onChange={e => setUsedWaiver(e.target.value)} /></Field>}
        <Field label="Eligible spend earlier this quarter (₹)" htmlFor={id + "-quarter"}><Input id={id + "-quarter"} inputMode="decimal" value={quarter} placeholder="0" onChange={e => setQuarter(e.target.value)} /></Field>
        <Field label="Eligible spend earlier this card year (₹)" htmlFor={id + "-year"}><Input id={id + "-year"} inputMode="decimal" value={year} placeholder="0" onChange={e => setYear(e.target.value)} /></Field>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={welcome} onChange={e => setWelcome(e.target.checked)} className="mt-1" />My first qualifying purchase is within 30 days of issue and I paid the first fee on time.</label>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={upi} onChange={e => setUpi(e.target.checked)} className="mt-1" />I paid a small offline merchant via RuPay UPI (prior-year turnover up to ₹20 lakh).</label>
    </details>
    {!valid && <p role="alert" className="text-sm text-alert">Check the amounts. The monthly limits are 2,000 fuel points and ₹200 of surcharge waivers.</p>}
    {result && <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 rounded-2xl border border-brand/25 bg-gradient-to-br from-brand-soft to-surface p-4 text-sm sm:p-5 [&_dd]:text-right [&_dd]:tabular-nums" aria-live="polite">
      <dt>Purchase points</dt><dd>{result.purchasePoints.toLocaleString("en-IN")}</dd>
      {result.welcomePoints > 0 && <><dt>Welcome points</dt><dd>3,000</dd></>}
      {result.milestonePoints > 0 && <><dt>Quarterly milestone points</dt><dd>1,000</dd></>}
      <dt className="self-end pt-2 font-semibold text-brand">Value towards IndianOil fuel</dt><dd className="figure self-end pt-2 text-xl text-brand">{formatMoney(result.fuelValuePaise)}</dd>
      <dt>Value if redeemed elsewhere</dt><dd>{formatMoney(result.portalValuePaise)}</dd>
      {fuel && <><dt>Fuel surcharge waiver</dt><dd>{formatMoney(result.surchargeWaiverPaise)}</dd></>}
      {result.renewalFeeWaiverPaise > 0 && <><dt>Renewal fee waived before tax</dt><dd>{formatMoney(result.renewalFeeWaiverPaise)}</dd></>}
    </dl>}
    <p className="hint">Redemption values are alternatives, before fees. GST on the fuel surcharge remains payable.</p>
    <details className="border-t border-rule pt-3 text-sm">
      <summary className="cursor-pointer py-1 font-medium">Card perks, exclusions and fees</summary>
      <ul className="my-3 list-disc space-y-2 pl-5">
        {[RBL_XTRA_RESEARCH.acceleratedRewards, RBL_XTRA_RESEARCH.baseReward, RBL_XTRA_RESEARCH.otherBenefits,
          RBL_XTRA_RESEARCH.milestoneBenefits, RBL_XTRA_RESEARCH.fuelSurchargeWaiver, RBL_XTRA_RESEARCH.feeWaiverCondition,
          RBL_XTRA_RESEARCH.excludedCategories, RBL_XTRA_RESEARCH.excludedMerchants].map(line => <li key={line}>{line}</li>)}
        <li>First-year and renewal fees are ₹1,500 plus GST. Redemption usually costs ₹99 plus GST. RBL waives the fee on qualifying IOCL conversions above 5,000 points.</li>
      </ul>
      <div className="flex flex-wrap gap-x-4 gap-y-2 font-medium text-brand">
        <a className="underline" href={RBL_XTRA_PRODUCT} target="_blank" rel="noreferrer">RBL product and station list</a>
        <a className="underline" href={RBL_XTRA_TERMS} target="_blank" rel="noreferrer">Card terms</a>
        <a className="underline" href="https://webassets.rbl.bank.in/document/Credit%20Cards/CardsScheduleCharges.pdf" target="_blank" rel="noreferrer">Schedule of charges</a>
      </div>
    </details>
  </div></Panel>;
}
