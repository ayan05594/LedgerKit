import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CardPurchasePlanner } from "@/components/cards/card-purchase-planner";

export default async function CardCalculatorPage({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  const { card } = await searchParams;
  return <div className="mx-auto max-w-3xl space-y-4">
    <Link href="/cards" className="inline-flex items-center gap-2 text-sm text-ink-2 hover:text-ink"><ArrowLeft className="size-4" /> Cards &amp; rewards</Link>
    <header>
      <h1 className="text-2xl font-semibold tracking-tight">Reward calculator</h1>
      <p className="hint mt-1">Estimate one purchase using the perks and earning rates for your card.</p>
    </header>
    <CardPurchasePlanner initialCard={card} />
  </div>;
}
