import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CardPurchasePlanner } from "@/components/cards/card-purchase-planner";

export default async function CardCalculatorPage({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  const { card } = await searchParams;
  return <div className="mx-auto w-full max-w-6xl space-y-5">
    <Link href="/cards" className="inline-flex min-h-9 items-center gap-2 text-sm font-medium text-ink-2 hover:text-brand"><ArrowLeft className="size-4" /> Cards &amp; rewards</Link>
    <header>
      <h1 className="text-[clamp(1.65rem,3vw,2.4rem)] font-semibold leading-tight tracking-[-0.045em]">Reward calculator</h1>
      <p className="hint mt-1">Estimate one purchase using the perks and earning rates for your card.</p>
    </header>
    <CardPurchasePlanner initialCard={card} />
  </div>;
}
