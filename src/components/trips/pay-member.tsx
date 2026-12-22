"use client";

import * as React from "react";
import { Copy, ExternalLink } from "lucide-react";
import { Button, Dialog, Input } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { tripPaymentContactSchema } from "@/lib/trip-payment-contact";
import { upiPaymentQuery } from "@/lib/upi-payment";
import type { TripMember } from "@/lib/trips";

const apps = [
  { name: "Google Pay", pay: "gpay://upi/pay", iosHome: "gpay://", androidHome: "tez://" },
  { name: "PhonePe", pay: "phonepe://pay", iosHome: "phonepe://", androidHome: "phonepe://" },
  { name: "Paytm", pay: "paytmmp://upi/pay", iosHome: "paytmmp://", androidHome: "paytmmp://" },
] as const;

export function PayMemberDialog({ member, amountPaise, onRecord, onClose }: {
  member: TripMember;
  amountPaise: number;
  onRecord: () => void;
  onClose: () => void;
}) {
  const [platform, setPlatform] = React.useState<"ios" | "android" | "other">("other");
  const [usePhone, setUsePhone] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1)) setPlatform("ios");
    else if (/Android/i.test(navigator.userAgent)) setPlatform("android");
  }, []);

  const parsed = tripPaymentContactSchema.safeParse(member.paymentContact);
  const contact = parsed.success ? parsed.data : undefined;
  const byPhone = !!contact?.phone && (usePhone || !contact.upiId);
  const destination = byPhone ? contact?.phone : contact?.upiId;
  const query = !byPhone && destination ? upiPaymentQuery(destination, member.name, amountPaise) : null;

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
      {destination ? <>
        {contact?.upiId && contact.phone && <div role="group" aria-label="Pay using" className="flex flex-wrap gap-2">
          <Button size="sm" variant={byPhone ? "secondary" : "primary"} aria-pressed={!byPhone} onClick={() => { setUsePhone(false); setNotice(""); }}>UPI ID</Button>
          <Button size="sm" variant={byPhone ? "primary" : "secondary"} aria-pressed={byPhone} onClick={() => { setUsePhone(true); setNotice(""); }}>Phone number</Button>
        </div>}
        <div><label className="field-label" htmlFor="trip-pay-destination">{byPhone ? "UPI-linked phone number" : "Payee UPI ID"}</label>
          <div className="flex items-center gap-2"><Input name="payee" id="trip-pay-destination" ref={input} readOnly value={destination} className="min-w-0 flex-1" />
            <Button size="sm" onClick={() => void copyDestination()}><Copy className="size-4" />Copy</Button></div>
          {notice && <p role="status" className="hint mt-1">{notice}</p>}
        </div>
        {byPhone && <p className="text-sm text-ink-2">Copy the number, open your UPI app and paste it into its pay-by-mobile search.</p>}
        {query && platform !== "ios" && <a className="btn btn-primary w-full" href={`upi://pay?${query}`}><ExternalLink className="size-4" />Open a UPI app</a>}
        {(platform === "ios" || (byPhone && platform === "android")) && <div>
          <p className="field-label">Choose an app installed on your phone</p>
          <div className="flex flex-wrap gap-2">{apps.map(app =>
            <a className="btn btn-secondary btn-sm" key={app.name} href={query ? `${app.pay}?${query}` : platform === "ios" ? app.iosHome : app.androidHome}>{app.name}</a>
          )}</div>
        </div>}
        <p className="hint">After your app confirms payment, return here and choose Record paid.</p>
      </> : <p className="text-sm text-ink-2">Payment details haven’t been added for {member.name}. Open Balances to add them, or ask this member to add their own.</p>}
    </div>}
  </Dialog>;
}
