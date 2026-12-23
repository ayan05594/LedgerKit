/** Amounts entered in the purchase planner are rupees. Round only at the stated reward boundary. */
export type PurchaseOffer = {
  label: string;
  kind: "points" | "cashback";
  rate: number;
  block?: number;
  /** Earn units as a percentage of spend, e.g. NeuCoins. */
  percentOfSpend?: boolean;
  unit?: string;
  value?: number;
  min?: number;
  max?: number;
  fixedUnits?: boolean;
  milestonePeriod?: string;
  /** Sorted thresholds and cumulative entitlement for one earning period. */
  milestones?: { spend: number; units: number }[];
  repeatMilestone?: boolean;
  cap?: number;
  period?: string;
  /** Some issuers round cashback down per purchase. */
  wholeUnits?: boolean;
  /** Round to the nearest reward unit per purchase before applying caps. */
  nearestWhole?: boolean;
  /** Cap depends on the cardholder's activity in the same period. */
  requiresHeadroom?: boolean;
};

export type CardOffers = {
  source: string;
  perks: string[];
  offers: PurchaseOffer[];
};

function milestoneEntitlement(paise: number, offer: PurchaseOffer) {
  const levels = offer.milestones!;
  if (offer.repeatMilestone) return Math.floor(paise / Math.round(levels[0].spend * 100)) * levels[0].units;
  return levels.reduce((units, level) => paise >= Math.round(level.spend * 100) ? level.units : units, 0);
}

export function describePurchaseOffer(offer: PurchaseOffer) {
  const unit = offer.unit ?? "points";
  if (offer.milestones) return offer.milestones.map(t => `${t.units} ${unit} at ₹${t.spend.toLocaleString("en-IN")}`).join(" · ");
  if (offer.fixedUnits) return `${offer.rate} ${unit} per qualifying payment`;
  if (offer.kind === "cashback") return `${offer.rate}% cashback`;
  if (offer.percentOfSpend) return `${offer.rate}% in ${unit}`;
  return `${offer.rate} ${unit} per ₹${offer.block}`;
}

export function purchaseEstimate(spend: number, offer: PurchaseOffer, headroom?: number, priorSpend = 0) {
  const perBlock = offer.kind === "points" && !offer.percentOfSpend && !offer.fixedUnits && !offer.milestones;
  if (!Number.isFinite(spend) || spend <= 0 || spend > 100_000_000 || (offer.requiresHeadroom && headroom == null) ||
      !Number.isFinite(offer.rate) || offer.rate < 0 ||
      ((offer.kind === "cashback" || offer.percentOfSpend) && offer.rate > 100) ||
      (perBlock && (!offer.block || !Number.isFinite(offer.block) || Math.round(offer.block * 100) < 1)) ||
      [offer.min, offer.max, offer.cap, offer.value, headroom, priorSpend].some(n => n != null && (!Number.isFinite(n) || n < 0))) return null;
  const paise = Math.round(spend * 100);
  let units = 0;
  if (paise >= Math.round((offer.min ?? 0) * 100) && paise <= Math.round((offer.max ?? Infinity) * 100)) {
    if (offer.milestones) {
      if (!offer.milestones.length) return null;
      const priorPaise = Math.round(priorSpend * 100);
      units = milestoneEntitlement(priorPaise + paise, offer) - milestoneEntitlement(priorPaise, offer);
    } else if (offer.fixedUnits) units = offer.rate;
    else if (perBlock) units = Math.floor(paise / Math.round(offer.block! * 100)) * offer.rate;
    else units = paise * offer.rate / 10000;
    if (offer.wholeUnits) units = Math.floor(units);
    else if (offer.nearestWhole) units = Math.round(units);
    else if (offer.kind === "cashback" || offer.percentOfSpend) units = Math.round(paise * offer.rate / 100) / 100;
  }
  const granted = Math.min(units, offer.cap ?? Infinity, headroom ?? Infinity);
  const pointValue = offer.kind === "cashback" ? 1 : offer.value;
  return { units: granted, valuePaise: pointValue == null ? null : Math.round(granted * pointValue * 100) };
}
