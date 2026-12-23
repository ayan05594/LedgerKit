import axis from "./card-offers/axis.json";
import sbi from "./card-offers/sbi.json";
import au from "./card-offers/au.json";
import rbl from "./card-offers/rbl.json";
import indusind from "./card-offers/indusind.json";
import idfc from "./card-offers/idfc.json";
import yes from "./card-offers/yes.json";
import other from "./card-offers/catalogue.json";
import type { CardOffers } from "../lib/rewards/purchase-estimate";

export const CARD_OFFERS_REVIEWED_ON = "2026-12-23";

export const reviewedCards: Readonly<Record<string, CardOffers>> = {
  ...other,
  ...axis,
  ...sbi,
  ...au,
  ...rbl,
  ...indusind,
  ...idfc,
  ...yes,
} as Record<string, CardOffers>;

export function offersForCard(name: string): CardOffers | undefined {
  return Object.hasOwn(reviewedCards, name) ? reviewedCards[name] : undefined;
}
