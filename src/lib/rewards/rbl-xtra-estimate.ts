export type RblPurchase = "listed" | "unlisted" | "otherFuel" | "retail" | "excluded";

interface RblEstimateInput {
  purchase: RblPurchase;
  amountPaise: number;
  monthlyPointsUsed: number;
  monthlyWaiverUsedPaise: number;
  quarterSpendBeforePaise: number;
  yearSpendBeforePaise: number;
  welcomeEligible: boolean;
  smallOfflineUpi: boolean;
}

export function estimateRblXtra(input: RblEstimateInput) {
  const { purchase, amountPaise, monthlyPointsUsed, monthlyWaiverUsedPaise, quarterSpendBeforePaise, yearSpendBeforePaise } = input;
  const qualifies = amountPaise > 0 && purchase !== "excluded" && !(input.smallOfflineUpi && amountPaise < 200_000);
  const blocks = qualifies ? Math.floor(amountPaise / 10_000) : 0;
  const purchasePoints = purchase === "listed" ? Math.min(blocks * 15, Math.max(0, 2_000 - monthlyPointsUsed))
    : purchase === "unlisted" ? 0 : blocks * 2;
  const crosses = (prior: number, threshold: number) => qualifies && prior < threshold && prior + amountPaise >= threshold;
  const milestonePoints = crosses(quarterSpendBeforePaise, 7_500_000) ? 1_000 : 0;
  const welcomePoints = qualifies && input.welcomeEligible && amountPaise > 50_000 ? 3_000 : 0;
  const points = purchasePoints + milestonePoints + welcomePoints;
  const fuel = purchase === "listed" || purchase === "unlisted" || purchase === "otherFuel";
  const surchargeWaiverPaise = qualifies && fuel && amountPaise >= 50_000 && amountPaise <= 400_000
    ? Math.min(Math.round(amountPaise / 100), Math.max(0, 20_000 - monthlyWaiverUsedPaise)) : 0;
  const renewalFeeWaiverPaise = crosses(yearSpendBeforePaise, 27_500_000) ? 150_000 : 0;
  return { purchasePoints, milestonePoints, welcomePoints, points, fuelValuePaise: points * 50,
    portalValuePaise: points * 10, surchargeWaiverPaise, renewalFeeWaiverPaise };
}
