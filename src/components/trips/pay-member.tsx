"use client";

import * as React from "react";
import { Copy, ExternalLink } from "lucide-react";
import { Button, Dialog, Input } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { tripPaymentContactSchema } from "@/lib/trip-payment-contact";
import { upiAppHomes, upiDevice, upiHandoff, type UpiDevice } from "@/lib/upi-payment";
import type { TripMember } from "@/lib/trips";

export function PayMemberDialog({ member, amountPaise, currentDuePaise = amountPaise, onRecord, onClose }: {
  member: TripMember;
  amountPaise: number;
  currentDuePaise?: number;
  onRecord: () => void;
  onClose: () => void;
}) {
  const [platform, setPlatform] = React.useState<UpiDevice>("other");
  const [usePhone, setUsePhone] = React.useState(false);
  const [attempted, setAttempted] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    setPlatform(upiDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints));
  }, []);

  const parsed = tripPaymentContactSchema.safeParse(member.paymentContact);
  const contact = parsed.success ? parsed.data : undefined;
  const byPhone = !!contact?.phone && (usePhone || !contact.upiId);
  const destination = byPhone ? contact?.phone : contact?.upiId;
  const handoff = !byPhone && destination ? upiHandoff(destination, member.name, amountPaise, platform) : null;
  const shortcuts = byPhone ? upiAppHomes(platform) : handoff?.shortcuts ?? [];

  function changeDestination(phone: boolean) {
    setUsePhone(phone);
    setAttempted(false);
    setNotice("");
  }

  async function copyDestination() {
    if (!destination) return;
    try {
      await navigator.clipboard.writeText(destination);
      setNotice(byPhone ? "Phone number copied." : "UPI ID copied.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setNotice("Select and copy the payment detail.");
    }
  }

  return <Dialog open title={`Pay ${member.name}`} description="Confirm the recipient and amount in your payment app."
    onOpenChange={open => { if (!open) onClose(); }}
    footer={<><Button onClick={onClose}>Close</Button>{amountPaise > 0 && <Button onClick={onRecord}>Record paid</Button>}</>}>
    {amountPaise <= 0 ? <p role="status">This payment is no longer due.</p> : <div className="space-y-4">
      <p className="figure text-3xl">{formatMoney(amountPaise)}</p>
      {currentDuePaise < amountPaise ? <div role="status" className="space-y-1 rounded-lg bg-paper p-3 text-sm">
        <p className="font-semibold">The trip balance changed.</p>
        <p>The amount due to {member.name} is now {formatMoney(currentDuePaise)}. If you already paid, choose Record paid to check the entry. Otherwise, close this window to see the current plan.</p>
      </div> : destination ? <>
        {contact?.upiId && contact.phone && <div role="group" aria-label="Pay using" className="flex flex-wrap gap-2">
          <Button size="sm" variant={byPhone ? "secondary" : "primary"} aria-pressed={!byPhone} onClick={() => changeDestination(false)}>UPI ID</Button>
          <Button size="sm" variant={byPhone ? "primary" : "secondary"} aria-pressed={byPhone} onClick={() => changeDestination(true)}>Phone number</Button>
        </div>}
        <div><label className="field-label" htmlFor="trip-pay-destination">{byPhone ? "UPI-linked phone number" : "Payee UPI ID"}</label>
          <div className="flex items-center gap-2"><Input name="payee" id="trip-pay-destination" ref={input} readOnly value={destination} className="min-w-0 flex-1" />
            <Button size="sm" onClick={() => void copyDestination()}><Copy className="size-4" />Copy</Button></div>
          {notice && <p role="status" className="hint mt-1">{notice}</p>}
        </div>
        {handoff && <div className="space-y-2">
          <a className="btn btn-primary w-full" href={handoff.primary} onClick={() => setAttempted(true)}>
            <ExternalLink className="size-4" />Pay with any UPI app
          </a>
          <p className="hint">{platform.startsWith("android")
            ? "Android opens your default UPI app or asks which installed app to use."
            : platform === "ios" ? "Your iPhone or iPad may open a compatible app directly. You can also choose a shortcut below."
            : "Open on a phone with a UPI app, or enter these details in your payment app."}</p>
        </div>}
        {byPhone && <p className="text-sm text-ink-2">Copy the number and search for it in your UPI app’s pay-by-mobile screen. Confirm the recipient’s name and enter {formatMoney(amountPaise)}.</p>}
        {(shortcuts.length > 0 || (handoff && handoff.primary !== handoff.standard)) && <details
          key={String(byPhone)} open={attempted || byPhone || undefined}
          className="rounded-lg border border-rule p-3 text-sm">
          <summary className="cursor-pointer font-medium">{byPhone ? "Open a payment app" : "More ways to open a UPI app"}</summary>
          <div className="mt-3 flex flex-wrap gap-2">
            {handoff && handoff.primary !== handoff.standard && <a className="btn btn-secondary btn-sm" href={handoff.standard}
              onClick={() => setAttempted(true)}>Try standard UPI link</a>}
            {shortcuts.map(app => <a className="btn btn-secondary btn-sm" key={app.name} href={app.href}
              onClick={() => setAttempted(true)}>{app.name}</a>)}
          </div>
        </details>}
        {attempted && <p className="hint" role="status">If no app opened, copy the {byPhone ? "phone number" : "UPI ID"} above and enter {formatMoney(amountPaise)} in your preferred app.</p>}
        <p className="hint">After your app confirms payment, return here and choose Record paid.</p>
      </> : <p className="text-sm text-ink-2">Payment details haven’t been added for {member.name}. Open Balances to add them, or ask this member to add their own.</p>}
    </div>}
  </Dialog>;
}
