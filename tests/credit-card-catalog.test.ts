import assert from "node:assert/strict";
import { RBL_XTRA_ID, RBL_XTRA_RULES } from "../src/data/rbl-xtra";
import { evaluateExpense, newCapLedger, type EngineExpense } from "../src/lib/rewards/engine";
import { estimateRblXtra } from "../src/lib/rewards/rbl-xtra-estimate";
import { readFileSync } from "node:fs";
import {
  CREDIT_CARD_CATALOG,
  CREDIT_CARD_CATALOG_META,
  CREDIT_CARD_CATALOG_VERIFIED_AT,
  CREDIT_CARD_ISSUER_SOURCES,
  SLICE_CREDIT_CARD_VERIFIED_AT,
  CREDIT_CARD_STARTER_CATALOG,
} from "../src/data/credit-card-catalog";
import { CREDIT_CARD_CATALOG_EXTRA_A } from "../src/data/credit-card-catalog-extra-a";
import { CREDIT_CARD_CATALOG_EXTRA_B } from "../src/data/credit-card-catalog-extra-b";
import {
  CREDIT_CARD_CATALOG_VERSION,
  CREDIT_CARD_INSTRUMENT_SEEDS,
  PARTIAL_REWARD_CARD_IDS,
  catalogProductIdentity,
} from "../src/data/credit-card-seed";
import {
  CREDIT_CARD_RESEARCH,
  CREDIT_CARD_RESEARCH_SOURCE,
  CREDIT_CARD_RESEARCH_VERSION,
  getCreditCardResearch,
  researchFeePaise,
  researchForexMarkupBps,
} from "../src/data/credit-card-research";
import {
  MANUAL_REWARD_EXPLANATION,
  manualRewardOutcome,
  rewardAutomationEnabled,
} from "../src/lib/rewards/coverage";

const extendedCatalog = [
  ...CREDIT_CARD_CATALOG_EXTRA_A,
  ...CREDIT_CARD_CATALOG_EXTRA_B,
];

const issuerHosts = new Set(
  CREDIT_CARD_ISSUER_SOURCES.map(({ url }) => new URL(url).hostname),
);
const issuerHostByName = new Map<string, string>(
  CREDIT_CARD_ISSUER_SOURCES.map(({ issuer, url }) => [
    issuer,
    new URL(url).hostname,
  ]),
);
const ids = CREDIT_CARD_CATALOG.map(({ id }) => id);
const storageIds = CREDIT_CARD_STARTER_CATALOG.map(
  ({ id, aliases }) => aliases[0] ?? `card-catalog-${id}`,
);

assert.equal(
  CREDIT_CARD_CATALOG.length,
  CREDIT_CARD_STARTER_CATALOG.length,
  "the discovery and seed catalogues must stay aligned",
);
assert.ok(
  CREDIT_CARD_CATALOG.length >= 40,
  "the initial India catalogue should retain broad issuer coverage",
);
assert.ok(
  CREDIT_CARD_INSTRUMENT_SEEDS.length >= 290,
  "production seed must publish the researched card catalogue",
);
assert.equal(
  new Set(CREDIT_CARD_INSTRUMENT_SEEDS.map(({ id }) => id)).size,
  CREDIT_CARD_INSTRUMENT_SEEDS.length,
  "production instrument IDs must be unique",
);
assert.equal(
  new Set(
    CREDIT_CARD_INSTRUMENT_SEEDS.map(({ issuer, name }) =>
      catalogProductIdentity(issuer, name),
    ),
  ).size,
  CREDIT_CARD_INSTRUMENT_SEEDS.length,
  "production instruments must not contain duplicate normalized products",
);
assert.equal(new Set(ids).size, ids.length, "catalogue IDs must be unique");
assert.equal(
  new Set(storageIds).size,
  storageIds.length,
  "database storage IDs and legacy aliases must be unique",
);
assert.equal(CREDIT_CARD_CATALOG_META.market, "India");
assert.match(CREDIT_CARD_CATALOG_VERIFIED_AT, /^\d{4}-\d{2}-\d{2}$/);

for (const card of CREDIT_CARD_CATALOG) {
  assert.ok(card.name.trim(), `${card.id} must have a name`);
  assert.ok(card.issuer.trim(), `${card.id} must have an issuer`);
  assert.ok(card.rewardSummary.trim(), `${card.id} must have a reward summary`);
  assert.ok(card.highlights.length > 0, `${card.id} must have a highlight`);
  assert.equal(
    card.verifiedAt,
    card.id === "slice-upi-credit-card"
      ? SLICE_CREDIT_CARD_VERIFIED_AT
      : CREDIT_CARD_CATALOG_VERIFIED_AT,
  );

  const source = new URL(card.sourceUrl);
  assert.equal(source.protocol, "https:", `${card.id} must use an HTTPS source`);
  assert.ok(
    issuerHosts.has(source.hostname),
    `${card.id} must link to an issuer-owned host (${source.hostname})`,
  );

  for (const fee of [card.fees.joiningInr, card.fees.annualInr]) {
    assert.ok(
      fee === null || (Number.isFinite(fee) && fee >= 0),
      `${card.id} contains an invalid fee`,
    );
  }
}

for (const card of CREDIT_CARD_STARTER_CATALOG) {
  assert.equal(
    card.rewardCoverage,
    "headline-summary",
    `${card.id} must not present a marketing summary as a calculation rule`,
  );
}

assert.ok(
  extendedCatalog.length >= 140,
  "the official-name catalogue should retain broad Indian issuer coverage",
);
assert.equal(
  new Set(extendedCatalog.map(({ id }) => id)).size,
  extendedCatalog.length,
  "extended catalogue IDs must be unique",
);

for (const card of extendedCatalog) {
  assert.ok(card.name.trim(), `${card.id} must have a name`);
  assert.ok(card.issuer.trim(), `${card.id} must have an issuer`);
  assert.equal(
    new URL(card.officialUrl).protocol,
    "https:",
    `${card.id} must use an HTTPS issuer source`,
  );
  assert.ok(
    ["active", "invite_only", "secured", "applications_paused", "discontinued"].includes(
      card.availability,
    ),
    `${card.id} has an invalid availability`,
  );
  assert.equal(
    new URL(card.officialUrl).hostname,
    issuerHostByName.get(card.issuer),
    `${card.id} must link to its issuer-owned catalogue host`,
  );
}

assert.ok(
  new Set([
    ...CREDIT_CARD_CATALOG.map(({ issuer }) => issuer),
    ...extendedCatalog.map(({ issuer }) => issuer),
  ]).size >= 15,
  "catalogue should cover at least 15 major Indian issuers",
);

assert.deepEqual(
  CREDIT_CARD_STARTER_CATALOG
    .flatMap(({ aliases }) => aliases)
    .sort(),
  [
    "card-amazon-pay-icici",
    "card-flipkart-axis",
    "card-hdfc-millennia-cc",
    "card-slice-rupay",
  ].sort(),
  "legacy catalogue IDs must remain stable",
);

const estimatedCatalogCards = CREDIT_CARD_INSTRUMENT_SEEDS
  .filter(({ rewardCoverage }) => rewardCoverage === "partial")
  .map(({ id }) => id)
  .sort();
assert.deepEqual(
  estimatedCatalogCards,
  [RBL_XTRA_ID, "card-flipkart-axis", "card-hdfc-millennia-cc", "card-slice-rupay"].sort(),
  "only maintained partial calculators may produce estimates",
);
const officialHostAliases = new Map<string, Set<string>>(
  CREDIT_CARD_ISSUER_SOURCES.map(({ issuer, url }) => [
    issuer,
    new Set([new URL(url).hostname]),
  ]),
);
for (const [issuer, hosts] of Object.entries({
  "ICICI Bank": ["www.icicibank.com"],
  "Axis Bank": ["www.axisbank.com"],
  "Kotak Mahindra Bank": ["www.kotak.bank.in"],
  "Federal Bank": ["www.federalbank.co.in"],
  "RBL Bank": ["webassets.rblbank.com"],
  "Standard Chartered India": ["www.sc.com"],
  "YES BANK": ["www.yesbank.in"],
})) {
  const allowed = officialHostAliases.get(issuer);
  assert.ok(allowed, `missing issuer host allowlist for ${issuer}`);
  hosts.forEach((host) => allowed.add(host));
}
const sliceCard = CREDIT_CARD_INSTRUMENT_SEEDS.find(
  ({ id }) => id === "card-slice-rupay",
);
assert.ok(sliceCard, "the stable Slice card ID must remain searchable");
assert.equal(sliceCard.name, "slice UPI Credit Card");
assert.equal(sliceCard.issuer, "slice Small Finance Bank");
assert.equal(sliceCard.network, "rupay");
assert.equal(sliceCard.annualFeeKnown, true);
assert.equal(sliceCard.annualFeePaise, 0);
assert.equal(sliceCard.joiningFeeKnown, true);
assert.equal(sliceCard.joiningFeePaise, 0);
assert.equal(sliceCard.unitValuePaise, 1);
assert.equal(
  sliceCard.rewardKind,
  "points",
  "monies are reward points redeemed later, not a wallet balance",
);
assert.equal(sliceCard.rewardCoverage, "partial");
assert.equal(sliceCard.verifiedAt, SLICE_CREDIT_CARD_VERIFIED_AT);
const flipkartAxis = CREDIT_CARD_INSTRUMENT_SEEDS.find(
  ({ id }) => id === "card-flipkart-axis",
);
assert.ok(flipkartAxis, "Flipkart Axis must remain in the selectable catalogue");
assert.equal(flipkartAxis.rewardCoverage, "partial");
assert.equal(flipkartAxis.rewardUnit, "INR");
assert.equal(flipkartAxis.unitValuePaise, 100);
assert.equal(
  (JSON.parse(flipkartAxis.options) as { floorRewardToWholeUnit?: boolean })
    .floorRewardToWholeUnit,
  true,
  "Axis cashback must be rounded down to a whole rupee per transaction",
);
const amazonPay = CREDIT_CARD_INSTRUMENT_SEEDS.find(
  ({ id }) => id === "card-amazon-pay-icici",
);
assert.ok(amazonPay, "Amazon Pay ICICI must remain in the selectable catalogue");
assert.equal(amazonPay.rewardCoverage, "manual");
assert.equal(amazonPay.unitValuePaise, 0);
for (const card of CREDIT_CARD_INSTRUMENT_SEEDS.filter(
  ({ rewardCoverage }) => rewardCoverage === "partial",
)) {
  assert.ok(
    card.unitValuePaise > 0,
    `${card.id} must have a usable INR conversion for its estimate`,
  );
}
assert.equal(
  CREDIT_CARD_CATALOG_VERSION,
  "india-2026-12-23-v9",
  "the workbook research import must invalidate an older catalogue sync marker",
);
assert.equal(CREDIT_CARD_RESEARCH_VERSION, "2026-09-09-second-pass");
assert.equal(CREDIT_CARD_RESEARCH_SOURCE.cardCount, 295);
assert.match(CREDIT_CARD_RESEARCH_SOURCE.sha256, /^[a-f0-9]{64}$/);
assert.equal(CREDIT_CARD_RESEARCH.length, CREDIT_CARD_INSTRUMENT_SEEDS.length);
assert.equal(
  CREDIT_CARD_RESEARCH.filter(({ status }) => status === "Selectable").length,
  249,
);
assert.equal(
  new Set(CREDIT_CARD_RESEARCH.map(({ issuer, name }) => `${issuer}\u0000${name}`))
    .size,
  CREDIT_CARD_RESEARCH.length,
  "workbook research identities must be unique",
);
assert.equal(researchFeePaise("₹1,000 + applicable taxes"), 100_000);
assert.equal(researchFeePaise("Lifetime-free positioning"), 0);
assert.equal(
  researchFeePaise("Published renewal fee applies; check current terms."),
  null,
);
assert.equal(researchForexMarkupBps("1.99% plus applicable taxes"), 199);
assert.equal(researchForexMarkupBps("As per primary card"), null);
assert.equal(rewardAutomationEnabled({ rewardCoverage: "manual" }), false);
assert.equal(rewardAutomationEnabled({ rewardCoverage: "partial" }), true);
assert.equal(rewardAutomationEnabled({ rewardCoverage: "exact" }), true);
assert.equal(
  CREDIT_CARD_INSTRUMENT_SEEDS.filter(({ rewardCoverage }) => rewardCoverage === "exact").length,
  0,
  "no catalogue card may claim exact coverage",
);
assert.equal(
  CREDIT_CARD_INSTRUMENT_SEEDS.filter(({ rewardCoverage }) => rewardCoverage === "manual").length,
  CREDIT_CARD_INSTRUMENT_SEEDS.length - PARTIAL_REWARD_CARD_IDS.size,
  "every catalogue card without a maintained calculator must remain manual",
);
assert.deepEqual(manualRewardOutcome(), {
  ruleId: null,
  ruleName: "Manual tracking",
  unitsMilli: 0,
  valuePaise: 0,
  cappedUnitsMilli: 0,
  explain: MANUAL_REWARD_EXPLANATION,
});

for (const card of CREDIT_CARD_INSTRUMENT_SEEDS) {
  const research = getCreditCardResearch(card.issuer, card.name);
  assert.ok(research, `${card.id} must have an exact workbook research row`);
  const options = JSON.parse(card.options) as {
    researchVersion?: string;
    catalogResearch?: { issuer?: string; name?: string };
  };
  assert.equal(options.researchVersion, CREDIT_CARD_RESEARCH_VERSION);
  assert.equal(options.catalogResearch?.issuer, card.issuer);
  assert.equal(options.catalogResearch?.name, card.name);
  assert.ok(
    card.catalogSummary.includes(research.baseReward ?? research.acceleratedRewards ?? ""),
    `${card.id} must publish its researched reward summary`,
  );
  assert.equal(
    card.verifiedAt,
    research.rewardResearchDate ??
      (card.id === "card-slice-rupay"
        ? SLICE_CREDIT_CARD_VERIFIED_AT
        : CREDIT_CARD_CATALOG_VERIFIED_AT),
  );
  assert.ok(
    ["active", "invite_only", "secured", "applications_paused", "discontinued"].includes(
      card.availability,
    ),
    `${card.id} has an invalid projected availability`,
  );
  assert.equal(new URL(card.officialUrl).protocol, "https:");
  assert.equal(
    officialHostAliases.get(card.issuer)?.has(
      new URL(card.officialUrl).hostname,
    ),
    true,
    `${card.id} must retain an issuer-owned source host`,
  );
  if (!card.annualFeeKnown) {
    assert.equal(
      card.annualFeePaise,
      0,
      `${card.id} must not encode an unknown annual fee as a known charge`,
    );
  }
  if (!card.joiningFeeKnown) {
    assert.equal(
      card.joiningFeePaise,
      0,
      `${card.id} must not encode an unknown joining fee as a known charge`,
    );
  }
}

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20260908120000_card_catalog_onboarding.sql",
    import.meta.url,
  ),
  "utf8",
);
const sliceRestoreMigration = readFileSync(
  new URL(
    "../supabase/migrations/20260909100000_restore_slice_upi_card.sql",
    import.meta.url,
  ),
  "utf8",
);
const researchMigration = readFileSync(
  new URL(
    "../supabase/migrations/20260910003000_import_card_reward_research.sql",
    import.meta.url,
  ),
  "utf8",
);
const researchedMigrationIds = [...researchMigration.matchAll(/^  \('([^']+)'/gm)]
  .map((match) => match[1]!)
  .filter((id) => id.startsWith("card-"));
assert.equal(researchedMigrationIds.length, CREDIT_CARD_INSTRUMENT_SEEDS.length);
assert.deepEqual(
  new Set(researchedMigrationIds),
  new Set(CREDIT_CARD_INSTRUMENT_SEEDS.map(({ id }) => id)),
  "the workbook migration must publish every exact catalogue card once",
);
assert.match(
  researchMigration,
  /"fee_note", "perks", "source_note", "options"/,
  "the workbook migration must persist structured research metadata",
);
assert.ok(
  researchMigration.includes(CREDIT_CARD_RESEARCH_VERSION),
  "the workbook migration must carry its research version",
);
const migratedCatalogIds = [
  ...migration.matchAll(/^  \('([^']+)'/gm),
  ...sliceRestoreMigration.matchAll(/^  \('([^']+)'/gm),
]
  .map((match) => match[1]!)
  .filter((id) => id.startsWith("card-"));
assert.deepEqual(
  new Set(migratedCatalogIds),
  new Set(CREDIT_CARD_INSTRUMENT_SEEDS.map(({ id }) => id)),
  "the timestamped migration must physically contain the current projection",
);
assert.equal(
  migratedCatalogIds.length,
  CREDIT_CARD_INSTRUMENT_SEEDS.length,
  "the timestamped migration must not insert duplicate catalogue rows",
);
assert.match(
  sliceRestoreMigration,
  /ON CONFLICT \("id"\) DO UPDATE SET[\s\S]*"is_catalog_card" = true/,
  "Slice must be restored in place without replacing historical expense links",
);
assert.match(
  sliceRestoreMigration,
  /FROM "public"\."expenses"[\s\S]*"instrument_id" = 'card-slice-rupay'[\s\S]*ON CONFLICT \("user_id", "instrument_id"\) DO NOTHING/,
  "only users with their own historical Slice expenses should be backfilled",
);
assert.match(
  sliceRestoreMigration,
  /'slice-base'[\s\S]*'points_per_block'[\s\S]*100,[\s\n]*1/,
  "Slice must retain its stable reward rule at 1 money per eligible INR 1",
);
assert.match(
  sliceRestoreMigration,
  /UPDATE "public"\."expenses"[\s\S]*expense\."reward_units_milli"::bigint \* 100[\s\S]*"unit_value_paise" = 100/,
  "legacy Slice reward units must be normalized without rewriting cash values",
);
assert.match(
  sliceRestoreMigration,
  /WHERE expense\."instrument_id" = 'card-slice-rupay'\s+AND expense\."user_id" IS NOT NULL\s+AND btrim\(expense\."user_id"\) <> ''/,
  "quarantined unowned expenses must not trip the tenant update guard",
);
assert.doesNotMatch(
  sliceRestoreMigration.slice(
    0,
    sliceRestoreMigration.indexOf('INSERT INTO "public"."instruments"'),
  ),
  /"reward_value_paise"\s*=/,
  "restoration must preserve historical reward values and manual overrides",
);
assert.match(
  sliceRestoreMigration,
  /UPDATE "public"\."user_onboarding"[\s\S]*"skipped_cards" = false[\s\S]*"instrument_id" = 'card-slice-rupay'/,
  "restored historical wallets must not remain marked as having no cards",
);
const migrationJournal = JSON.parse(
  readFileSync(
    new URL("../supabase/migrations/meta/_journal.json", import.meta.url),
    "utf8",
  ),
) as { entries: { idx: number; tag: string }[] };
assert.ok(
  migrationJournal.entries.some(
    ({ idx, tag }) =>
      idx === 11 && tag === "20260909100000_restore_slice_upi_card",
  ),
  "the Slice restoration must be registered for drizzle-kit migrate",
);
assert.ok(
  migrationJournal.entries.some(
    ({ idx, tag }) =>
      idx === 12 && tag === "20260910003000_import_card_reward_research",
  ),
  "the workbook import must be registered for drizzle-kit migrate",
);
assert.match(
  migration,
  /ADD COLUMN "is_catalog_card" boolean DEFAULT false NOT NULL/,
  "unverified legacy cards must be private by default",
);
assert.match(
  migration,
  /FROM public\.user_onboarding[\s\S]*FOR UPDATE;/,
  "card selection replacement must serialize per user",
);
assert.match(
  migration,
  /INSERT INTO "user_onboarding" \([\s\S]*SELECT\s+users\."id"::text,\s+NULL,\s+false\s+FROM "auth"\."users"/,
  "every account that predates onboarding must make a fresh wallet choice on its next login",
);
assert.match(
  migration,
  /"fee_note", "perks", "source_note",\s*\n\s*"catalog_category"/,
  "migration-only deploys must retain researched perks and caveats",
);
assert.doesNotMatch(
  migration,
  /SET "reward_coverage" = 'exact'/,
  "stale calculator rows must not promote catalogue cards to exact coverage",
);
assert.match(
  migration,
  /SET "reward_coverage" = CASE[\s\S]*THEN 'partial'[\s\S]*ELSE 'manual'/,
  "the migration must keep partial estimates explicit and every other catalogue card manual",
);

const seedSource = readFileSync(
  new URL("../src/db/seed.ts", import.meta.url),
  "utf8",
);
assert.match(
  seedSource,
  /const manualCatalogCardIds = CARDS[\s\S]*?!PARTIAL_REWARD_CARD_IDS\.has\(card\.id\)[\s\S]*?delete\(rewardRules\)[\s\S]*?inArray\(rewardRules\.instrumentId, manualCatalogCardIds\)/,
  "idempotent seeding must remove stale executable rules from manual catalogue cards",
);
assert.match(
  seedSource,
  /const publishRules =\s*!isCatalogCard \|\| PARTIAL_REWARD_CARD_IDS\.has\(card\.id\);[\s\S]*?\(publishRules \? card\.rules : \[\]\)/,
  "idempotent seeding must publish rules only for maintained catalogue calculators",
);
assert.match(seedSource, /id: "fka-cleartrip"[\s\S]*?rateBps: 500/);
assert.doesNotMatch(
  seedSource,
  /id: "api-/,
  "Amazon Pay ICICI must not regain an incomplete calculator",
);

const partialCalculatorMigration = readFileSync(
  new URL(
    "../supabase/migrations/20260908192000_partial_reward_calculators.sql",
    import.meta.url,
  ),
  "utf8",
);
for (const ruleId of [
  "mcc-smartbuy-downgrade",
  "mcc-partners",
  "mcc-base",
]) {
  assert.ok(
    partialCalculatorMigration.includes(`'${ruleId}'`),
    `${ruleId} must be installed by migrations, not only by the optional seed`,
  );
}
assert.match(
  partialCalculatorMigration,
  /estimate, not a statement replica/i,
  "the maintained calculator must remain explicitly partial",
);
assert.match(
  partialCalculatorMigration,
  /SET reward_coverage = 'manual'[\s\S]*?'card-flipkart-axis'[\s\S]*?'card-amazon-pay-icici'/,
  "calculators with unresolved statement-cycle and transaction-classification gaps must be manual",
);
assert.match(
  partialCalculatorMigration,
  /excluded_categories = '\["fuel","rent","taxes","credit-card-bill","wallet-load","emi"\]'/,
  "HDFC Millennia exclusions must follow the maintained issuer terms",
);
assert.match(
  partialCalculatorMigration,
  /'mcc-partners'[\s\S]*?'mcc-accelerated', '\["gift-cards"\]'/,
  "gift-card purchases at accelerated merchants must fall through to the 1% base rule",
);
assert.doesNotMatch(
  partialCalculatorMigration,
  /'(?:fka|api)-/,
  "manual catalogue cards must not retain production reward rules",
);

const flipkartCalculatorMigration = readFileSync(
  new URL(
    "../supabase/migrations/20260910113000_enable_flipkart_axis_estimates.sql",
    import.meta.url,
  ),
  "utf8",
);
for (const ruleId of [
  "fka-myntra",
  "fka-flipkart",
  "fka-cleartrip",
  "fka-partners",
  "fka-base",
]) {
  assert.ok(
    flipkartCalculatorMigration.includes(`'${ruleId}'`),
    `${ruleId} must be installed for migration-only deploys`,
  );
}
assert.match(
  flipkartCalculatorMigration,
  /reward_coverage = 'partial'/,
  "Flipkart Axis calculations must remain labelled as estimates",
);

{
  const card = CREDIT_CARD_INSTRUMENT_SEEDS.find(row => row.id === RBL_XTRA_ID)!;
  assert.equal(card.annualFeePaise, 150_000);
  assert.equal(card.rewardUnit, "Fuel Points");
  const ledger = newCapLedger();
  const instrument = { ...card, statementDay: 1, overallCapUnits: null, overallCapPeriod: "none" as const, excludedCategories: [], defaultFlags: {} };
  const purchase: EngineExpense = { id: "fixture", eligiblePaise: 10_000, occurredAt: "2026-12-23", categorySlug: "fuel",
    merchantSlug: "rbl-listed-indianoil", paymentAppSlug: null, channel: "offline", flags: {} };
  const earn = (change: Partial<EngineExpense>) => evaluateExpense(instrument, RBL_XTRA_RULES, { ...purchase, ...change }, ledger);
  assert.equal(earn({ eligiblePaise: 9_999 }).unitsMilli, 0);
  assert.equal(earn({ eligiblePaise: 1_330_000 }).unitsMilli, 1_995_000);
  assert.equal(earn({}).valuePaise, 250);
  assert.equal(earn({}).valuePaise, 0);
  assert.equal(earn({ occurredAt: "2027-01-01" }).unitsMilli, 15_000);
  assert.equal(earn({ merchantSlug: null }).unitsMilli, 0);
  assert.equal(earn({ merchantSlug: "non-indianoil-fuel" }).unitsMilli, 2_000);
  assert.equal(earn({ categorySlug: "dining-out", merchantSlug: null, eligiblePaise: 19_999 }).unitsMilli, 2_000);
  assert.equal(earn({ categorySlug: "trains" }).valuePaise, 0);
  assert.equal(earn({ categorySlug: "rent", occurredAt: "2026-11-30" }).valuePaise, 0);
  assert.equal(earn({ categorySlug: "rent", occurredAt: "2026-12-01" }).unitsMilli, 2_000);
  assert.equal(earn({ eligiblePaise: 199_999, flags: { rblSmallMerchantUpi: true }, channel: "upi", occurredAt: "2027-01-01" }).valuePaise, 0);
  assert.equal(earn({ eligiblePaise: 200_000, flags: { rblSmallMerchantUpi: true }, channel: "upi", occurredAt: "2027-01-01" }).unitsMilli, 300_000);
  assert.equal(earn({ flags: { rblExcludedSpend: true }, occurredAt: "2027-01-01" }).valuePaise, 0);
  const scenario = { purchase: "listed" as const, amountPaise: 50_000, monthlyPointsUsed: 1_990,
    monthlyWaiverUsedPaise: 19_600, quarterSpendBeforePaise: 7_450_000, yearSpendBeforePaise: 27_450_000,
    welcomeEligible: true, smallOfflineUpi: false };
  assert.deepEqual(estimateRblXtra(scenario), { purchasePoints: 10, milestonePoints: 1000, welcomePoints: 0,
    points: 1010, fuelValuePaise: 50_500, portalValuePaise: 10_100, surchargeWaiverPaise: 400, renewalFeeWaiverPaise: 150_000 });
  assert.equal(estimateRblXtra({ ...scenario, amountPaise: 50_001 }).welcomePoints, 3_000);
  assert.equal(estimateRblXtra({ ...scenario, quarterSpendBeforePaise: 7_500_000 }).milestonePoints, 0);
  assert.equal(estimateRblXtra({ ...scenario, smallOfflineUpi: true }).points, 0);
  for (const amountPaise of [49_999, 400_001]) assert.equal(estimateRblXtra({ ...scenario, amountPaise }).surchargeWaiverPaise, 0);
  assert.equal(estimateRblXtra({ ...scenario, amountPaise: 400_000, monthlyWaiverUsedPaise: 0 }).surchargeWaiverPaise, 4000);
  assert.equal(estimateRblXtra({ ...scenario, purchase: "unlisted" }).purchasePoints, 0);
}
console.log(
  `credit-card catalogue: ${CREDIT_CARD_INSTRUMENT_SEEDS.length} unique projected cards (${CREDIT_CARD_INSTRUMENT_SEEDS.filter(({ availability }) => availability !== "discontinued").length} selectable)`,
);
