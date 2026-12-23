"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Dialog, Field, Select } from "@/components/ui/primitives";
import { departTripMember } from "@/lib/client-api";
import { formatMoney } from "@/lib/money";
import type { TripMember } from "@/lib/trips";

export function MemberDepartureDialog({ tripId, tripName, member, netPaise, directBalances, hasPendingFiling, successors, onClose, onSettle, onActivity, onShare }: {
  tripId: string;
  tripName: string;
  member: TripMember;
  netPaise: number;
  directBalances?: { owed: number; due: number };
  hasPendingFiling: boolean;
  successors?: TripMember[];
  onClose: () => void;
  onSettle: () => void;
  onActivity: () => void;
  onShare: () => void;
}) {
  const cache = useQueryClient();
  const [choice, setChoice] = useState("");
  const successor = successors?.find(s => s.id === choice);
  const departure = useMutation({
    mutationFn: () => departTripMember(tripId, member.id, successor?.id),
    onSuccess: async () => {
      if (member.isSelf) {
        window.location.replace("/trips");
      } else {
        await cache.invalidateQueries({ queryKey: ["trips"] });
        onClose();
      }
    },
    onError: () => cache.invalidateQueries({ queryKey: ["trips", tripId] }),
  });
  const title = member.isSelf ? "Leave trip" : `Remove ${member.name} from trip`;
  const subject = member.isSelf ? "You" : member.name;
  const balance = formatMoney(Math.abs(netPaise));
  const outstanding = netPaise < 0
    ? `${subject} still ${member.isSelf ? "owe" : "owes"} ${balance}.`
    : `${subject} still ${member.isSelf ? "need" : "needs"} to receive ${balance}.`;
  let content;
  let action;
  if (directBalances && directBalances.owed > 0 && directBalances.due > 0) {
    content = `${subject} ${member.isSelf ? "owe" : "owes"} ${formatMoney(directBalances.owed)} and still ${member.isSelf ? "need" : "needs"} to receive ${formatMoney(directBalances.due)}. Settle both before leaving.`;
    action = <Button variant="primary" onClick={onSettle}>Smart settle</Button>;
  } else if (netPaise !== 0) {
    content = `${outstanding} Settle this balance before ${member.isSelf ? "leaving" : "removing this member"}.`;
    action = <Button variant="primary" onClick={onSettle}>Smart settle</Button>;
  } else if (hasPendingFiling) {
    content = "Your balance is settled. Finish filing your pending expense in Activity before leaving.";
    action = <Button variant="primary" onClick={onActivity}>View activity</Button>;
  } else if (successors && !successors.length) {
    content = "Another member needs to take over as organizer. Invite someone to join or restore a joined member’s access, then choose them here.";
    action = <Button variant="primary" onClick={onShare}>Share trip</Button>;
  } else {
    content = <div className="space-y-3">
      {successors && <Field label="New organizer" htmlFor="trip-successor" hint="The new organizer will manage the trip and its members.">
        <Select id="trip-successor" value={successor?.id ?? ""} disabled={departure.isPending} required onChange={e => setChoice(e.target.value)}>
          <option value="">Choose a joined member</option>
          {successors.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Field>}
      <p>{subject} will leave the trip and future splits. Past expenses and settlements stay in the trip history.</p>
    </div>;
    const actionLabel = successors ? "Transfer and leave" : member.isSelf ? "Leave trip" : "Remove member";
    action = <Button variant="danger" disabled={!!successors && !successor} loading={departure.isPending} onClick={() => departure.mutate()}>{actionLabel}</Button>;
  }
  return <Dialog open title={title} description={tripName} onOpenChange={open => { if (!open && !departure.isPending) onClose(); }}
    footer={<>
      <Button disabled={departure.isPending} onClick={onClose}>Cancel</Button>
      {action}
    </>}>
    <div className="break-words text-sm">{content}</div>
    {departure.error && <p className="mt-2 text-sm text-alert" role="alert">{departure.error.message}</p>}
  </Dialog>;
}
