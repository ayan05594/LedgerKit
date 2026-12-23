import assert from "node:assert/strict";
import { test } from "node:test";
import { CREDIT_CARD_RESEARCH } from "../src/data/credit-card-research";
import { offersForCard, reviewedCards } from "../src/data/card-offers";
import { purchaseEstimate } from "../src/lib/rewards/purchase-estimate";

test("cashback is calculated in paise and constrained by both the published cap and available headroom", () => {
  const offer = { label: "Eligible spend", kind: "cashback" as const, rate: 5, cap: 100 };
  assert.deepEqual(purchaseEstimate(123.45, offer), { units: 6.17, valuePaise: 617 });
  assert.deepEqual(purchaseEstimate(5000, offer, 12.25), { units: 12.25, valuePaise: 1225 });
  assert.deepEqual(purchaseEstimate(5000, offer, 1000), { units: 100, valuePaise: 10000 });
  assert.deepEqual(purchaseEstimate(100, offer, 0), { units: 0, valuePaise: 0 });
  assert.equal(purchaseEstimate(999.99, { ...offer, min: 1000 })?.units, 0);
  assert.equal(purchaseEstimate(123.45, { ...offer, wholeUnits: true })?.units, 6);
});

test("points earn on full blocks and retain their denomination until a redemption value is specified", () => {
  const offer = { label: "Dining", kind: "points" as const, rate: 3, block: 150 };
  assert.deepEqual(purchaseEstimate(449.99, offer), { units: 6, valuePaise: null });
  assert.deepEqual(purchaseEstimate(450, { ...offer, value: 0.25 }), { units: 9, valuePaise: 225 });
  assert.equal(purchaseEstimate(10, { ...offer, block: 0 }), null);
  assert.equal(purchaseEstimate(NaN, offer), null);
  assert.equal(purchaseEstimate(10, offer, -1), null);
});

test("Axis ACE rounds each purchase and Airtel's variable ceiling is required, including a ceiling of zero", () => {
  const ace = offersForCard("Axis Bank ACE Credit Card")!.offers.find(o => o.rate === 1.5)!;
  assert.equal(purchaseEstimate(1250, ace)?.units, 19);
  assert.equal(purchaseEstimate(1233.33, ace)?.units, 18);
  const telecom = offersForCard("Airtel Axis Bank Credit Card")!.offers.find(o => o.rate === 25)!;
  assert.equal(purchaseEstimate(2000, telecom), null);
  assert.equal(purchaseEstimate(2000, telecom, 0)?.units, 0);
  assert.equal(purchaseEstimate(2000, telecom, 180)?.units, 180);
  assert.equal(purchaseEstimate(123.99, telecom, 300)?.units, 30);
  assert.equal(purchaseEstimate(199.99, { ...telecom, rate: 1 }, 300)?.units, 1);
});

test("each researched offer maps to a selectable variant and has an issuer reference", () => {
  const selectable = new Set(CREDIT_CARD_RESEARCH.filter(c => c.status === "Selectable").map(c => c.name));
  assert.deepEqual(new Set([...Object.keys(reviewedCards), "IndianOil XTRA RBL Bank Credit Card"]), selectable);
  for (const [name, card] of Object.entries(reviewedCards)) {
    assert.ok(selectable.has(name), name);
    assert.equal(new URL(card.source).protocol, "https:", name);
    assert.ok(card.perks.length || card.offers.length, name);
    for (const offer of card.offers) {
      if (offer.milestones) {
        const levels = offer.milestones;
        assert.ok(levels.length && levels.every((level, i) => level.spend > (levels[i - 1]?.spend ?? 0) && level.units > (levels[i - 1]?.units ?? 0)), name);
        assert.ok(!offer.repeatMilestone || levels.length === 1, name);
      }
      assert.ok(offer.label && purchaseEstimate(1000, offer, offer.requiresHeadroom ? 300 : undefined), name + ": " + offer.label);
      assert.ok(offer.cap == null || offer.period, name + ": cap period");
    }
  }
  assert.equal(offersForCard("unlisted card"), undefined);
});

test("fixed per-payment rewards enforce both amount boundaries", () => {
  const offer = { label: "Eligible UPI", kind: "points" as const, rate: 5, fixedUnits: true, min: 100, max: 1999.99 };
  assert.equal(purchaseEstimate(99.99, offer)?.units, 0);
  assert.equal(purchaseEstimate(100, offer)?.units, 5);
  assert.equal(purchaseEstimate(1999.99, offer)?.units, 5);
  assert.equal(purchaseEstimate(2000, offer)?.units, 0);
});

test("HDFC applies the IndianOil grocery minimum by category and MoneyBack+ earns in complete ₹200 blocks", () => {
  const oil = offersForCard("IndianOil HDFC Bank Credit Card")!.offers;
  const fuel = oil.find(o => o.label.includes("first six months"))!;
  const groceries = oil.find(o => o.label.toLowerCase().includes("grocer"))!;
  assert.deepEqual(purchaseEstimate(100, fuel), { units: 5, valuePaise: 480 });
  assert.equal(purchaseEstimate(100, groceries)?.units, 0);

  const retail = offersForCard("HDFC Bank MoneyBack+ Credit Card")!.offers.find(o => o.label.includes("retail"))!;
  assert.equal(purchaseEstimate(199.99, retail)?.units, 0);
  assert.equal(purchaseEstimate(200, retail)?.units, 2);
});

test("milestone estimates award just the new tickets unlocked by the purchase", () => {
  const offer = { label: "Tickets", kind: "points" as const, rate: 0, milestones: [{ spend: 10000, units: 1 }, { spend: 15000, units: 2 }] };
  assert.equal(purchaseEstimate(4999.99, offer, undefined, 10000)?.units, 0);
  assert.equal(purchaseEstimate(5000, offer, undefined, 10000)?.units, 1);
  assert.equal(purchaseEstimate(40000, offer, undefined, 16000)?.units, 0);
  const recurring = { ...offer, milestones: [{ spend: 10000, units: 1 }], repeatMilestone: true };
  assert.equal(purchaseEstimate(20500, recurring, undefined, 9750)?.units, 3);
});
