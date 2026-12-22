import { tripPaymentContactSchema } from "./trip-payment-contact";

// A phone number is resolved inside the payment app. Only a member's saved VPA
// can be used as the payee address in a UPI intent.
export function upiPaymentQuery(upiId: string, payee: string, amountPaise: number) {
  const contact = tripPaymentContactSchema.safeParse({ upiId });
  if (!contact.success || !contact.data.upiId || !payee.trim() || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) return null;
  const rupees = Math.floor(amountPaise / 100);
  const paise = String(amountPaise % 100).padStart(2, "0");
  return new URLSearchParams({
    pa: contact.data.upiId, pn: payee.trim(), am: `${rupees}.${paise}`, cu: "INR",
  }).toString().replace(/\+/g, "%20");
}
