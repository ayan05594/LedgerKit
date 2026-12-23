import type { CreditCardResearch } from "./credit-card-research";
import type { EngineRule } from "../lib/rewards/engine";

export const RBL_XTRA_ID = "card-catalog-extended-rbl-bank-indianoil-xtra-rbl-bank-credit-card";
export const RBL_XTRA_NAME = "IndianOil XTRA RBL Bank Credit Card";
export const RBL_XTRA_PRODUCT = "https://www.rbl.bank.in/personal-banking/cards/credit-cards/indianoil-rbl-bank-xtra-credit-card";
export const RBL_XTRA_TERMS = "https://webassets.rbl.bank.in/document/credit-cards/tnc-indianoil-rbl-bank-extra-credit-card.pdf";

export const RBL_XTRA_RESEARCH: Partial<CreditCardResearch> = {
  baseReward: "Earn 2 Fuel Points for each full ₹100 of eligible retail spend.",
  acceleratedRewards: "Participating IndianOil terminals earn 15 Fuel Points per full ₹100 of fuel.",
  rewardPointValue: "Fuel conversion values each point at ₹0.50. Other RBL portal redemptions value it at ₹0.10.",
  caps: "Up to 2,000 accelerated Fuel Points per month. Ordinary retail points are uncapped.",
  minimumTransaction: "₹100 in one eligible purchase earns the first block.",
  excludedCategories: "Insurance, cash and quasi-cash, railway and education payments, wallet funding, specified government and contracted services, MCC 5960, Bills2Pay, EMI conversions, fees and taxes.",
  excludedMerchants: "Accelerated earning requires a terminal on RBL’s IndianOil list. Small offline merchants paid via RuPay UPI earn no benefits below ₹2,000 (prior-year turnover up to ₹20 lakh).",
  joiningFee: "₹1,500 plus GST for the first membership year",
  annualFee: "₹1,500 plus GST",
  forexMarkup: "3.5% plus applicable taxes",
  feeWaiverCondition: "₹2.75 lakh of eligible annual spend waives the renewal fee.",
  milestoneBenefits: "1,000 Fuel Points once per calendar quarter at ₹75,000 of qualifying purchases.",
  fuelSurchargeWaiver: "1% on fuel purchases of ₹500–₹4,000 inclusive, up to ₹200 per month. GST on the surcharge remains payable.",
  otherBenefits: "3,000 welcome points after one eligible purchase above ₹500 within 30 days of issue and timely first-year fee payment. Points normally expire after two years. The RuPay version supports UPI and NCMC transit.",
  officialSourceUrl: RBL_XTRA_PRODUCT,
  rewardSourceUrl: RBL_XTRA_TERMS,
  effectiveDate: "Revised exclusions from 1 December 2026",
  rewardResearchDate: "2026-12-23",
  rewardSourceType: "RBL product page, card terms and FAQ",
  rewardResearchNote: "Expense estimates value points for fuel redemption. Choose Fuel and the matching fuel-station merchant. Monthly caps use calendar months. Compare separate bonuses and fee savings in the calculator.",
};

export const RBL_XTRA_FLAGS = [
  { key: "rblExcludedSpend", label: "Excluded under RBL’s terms", hint: "Includes Bills2Pay, cash-like purchases and excluded merchant codes.", default: false },
  { key: "rblSmallMerchantUpi", label: "RuPay UPI at a small offline merchant", hint: "Applies below ₹2,000 at merchants with prior-year turnover up to ₹20 lakh.", default: false },
];

export const RBL_XTRA_MERCHANTS = [
  { id: "mer-rbl-listed-indianoil", slug: "rbl-listed-indianoil", name: "IndianOil (RBL-listed terminal)", categorySlug: "fuel", colorHex: "#E5661F", isSystem: true },
  { id: "mer-non-indianoil-fuel", slug: "non-indianoil-fuel", name: "Other fuel station (outside IndianOil)", categorySlug: "fuel", colorHex: "#486581", isSystem: true },
];

const excluded = ["trains", "education", "courses", "emi", "credit-card-bill", "insurance", "taxes", "bank-charges", "wallet-load"];
const legacyExclusions = ["rent", "bills", "electricity", "water-gas"];
const defaults: EngineRule = {
  id: "", name: "", priority: 0, isBase: false, matchMerchants: [], matchCategories: [], matchApps: [], channel: "any",
  rateType: "points_per_block", rateBps: 0, blockSizePaise: 10_000, pointsPerBlock: 0, minTxnPaise: 0, maxTxnPaise: null,
  capUnits: null, capPeriod: "none", capGroup: "", excludeCategories: [], excludeMerchants: [], requiresFlag: null,
  requiresFlagValue: true, validFrom: null, validTo: null, active: true,
};

const rules: (Pick<EngineRule, "id" | "name"> & Partial<EngineRule>)[] = [
  { id: "rbl-xtra-fuel", name: "Listed IndianOil terminal", matchCategories: ["fuel"], matchMerchants: ["rbl-listed-indianoil"], pointsPerBlock: 15, capUnits: 2_000, capPeriod: "month" },
  { id: "rbl-xtra-other-fuel", name: "Other fuel retailer", matchCategories: ["fuel"], matchMerchants: ["non-indianoil-fuel"], pointsPerBlock: 2 },
  { id: "rbl-xtra-base", name: "Eligible retail", isBase: true, pointsPerBlock: 2, excludeCategories: ["fuel", ...excluded], excludeMerchants: ["irctc"] },
  { id: "rbl-xtra-pre-dec-utilities", name: "Earlier utility and rent exclusions", matchCategories: legacyExclusions, validTo: "2026-11-30" },
  // Explicit exclusions outrank even a matching fuel merchant and category.
  { id: "rbl-xtra-excluded", name: "Issuer-excluded transaction", isBase: true, requiresFlag: "rblExcludedSpend", priority: 1000 },
  { id: "rbl-xtra-small-upi", name: "Small offline RuPay UPI merchant", channel: "upi", maxTxnPaise: 199_999, requiresFlag: "rblSmallMerchantUpi", priority: 1000 },
];
export const RBL_XTRA_RULES: EngineRule[] = rules.map(rule => ({ ...defaults, capGroup: rule.id, ...rule }));
export const RBL_XTRA_RULE_ROWS = RBL_XTRA_RULES.map(rule => ({
  ...rule, instrumentId: RBL_XTRA_ID,
  matchApps: JSON.stringify(rule.matchApps), matchCategories: JSON.stringify(rule.matchCategories),
  matchMerchants: JSON.stringify(rule.matchMerchants), excludeCategories: JSON.stringify(rule.excludeCategories),
  excludeMerchants: JSON.stringify(rule.excludeMerchants),
}));
