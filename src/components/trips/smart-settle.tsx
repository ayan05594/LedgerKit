import { ArrowRight, Check } from "lucide-react";
import type { TripSettlementSuggestion } from "@/lib/trips";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/primitives";

interface PlanProps {
  simplified: boolean;
  suggestions: TripSettlementSuggestion[];
  names: Map<string, string>;
  selfId?: string;
  organizer: boolean;
  onSelect: (suggestion: TripSettlementSuggestion) => void;
  onPay: (suggestion: TripSettlementSuggestion) => void;
}

export function SettlementPlan({ suggestions, names, selfId, organizer, simplified, onSelect, onPay }: PlanProps) {
  if (!suggestions.length) return <p className="hint flex items-center gap-2 py-3"><Check className="size-4 text-gain" />Everyone is settled up.</p>;
  const involvesViewer = (p: TripSettlementSuggestion) => p.fromMemberId === selfId || p.toMemberId === selfId;
  const sorted = [...suggestions].sort((a, b) => Number(involvesViewer(b)) - Number(involvesViewer(a)));
  return <div>
    <p className="hint mb-2">{simplified ? "Balances are combined across the group to reduce payments." : "Each unpaid share goes to the member who covered it."} Record a payment after money changes hands.</p>
    {sorted.map(p => {
      const sent = p.fromMemberId === selfId;
      const received = p.toMemberId === selfId;
      return <div key={p.fromMemberId + p.toMemberId} className="flex flex-wrap items-center gap-3 border-b border-rule py-3 last:border-0">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm">{sent ? "You" : names.get(p.fromMemberId)} <ArrowRight className="inline size-3" aria-label="pays" /> {received ? "You" : names.get(p.toMemberId)}</p>
          <p className="figure text-lg">{formatMoney(p.amountPaise)}</p>
        </div>
        {sent && <Button size="sm" variant="primary" aria-label={`Pay ${names.get(p.toMemberId)}`} onClick={() => onPay(p)}>Pay</Button>}
        {(organizer || sent || received) && <Button size="sm" onClick={() => onSelect(p)}>
          {sent ? "Record paid" : received ? "Record received" : "Record payment"}
        </Button>}
      </div>;
    })}
  </div>;
}
