import { tripPaymentContactSchema } from "./trip-payment-contact";

export type UpiDevice = "android-chromium" | "android" | "ios" | "other";

export function upiDevice(userAgent: string, platform: string, touchPoints: number): UpiDevice {
  if (/iPhone|iPad|iPod/i.test(userAgent) || (/Mac/i.test(platform) && touchPoints > 1)) return "ios";
  if (!/Android/i.test(userAgent)) return "other";
  return /Chrome\//i.test(userAgent) && !/; wv\)/i.test(userAgent) ? "android-chromium" : "android";
}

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

const upiApps = [
  { name: "Google Pay", scheme: "gpay://upi/pay", androidPackage: "com.google.android.apps.nbu.paisa.user", iosHome: "gpay://", androidHome: "tez://" },
  { name: "PhonePe", scheme: "phonepe://pay", androidPackage: "com.phonepe.app", iosHome: "phonepe://", androidHome: "phonepe://" },
  { name: "Paytm", scheme: "paytmmp://pay", androidPackage: "net.one97.paytm", iosHome: "paytmmp://", androidHome: "paytmmp://" },
] as const;

// A package-free VIEW intent lets Android resolve every installed UPI handler.
// A device can open its default directly. Never attach a callback implying payment success.
function androidPaymentIntent(query: string, targetPackage?: string) {
  const target = targetPackage ? `package=${targetPackage};` : "";
  return `intent://pay?${query}#Intent;scheme=upi;action=android.intent.action.VIEW;${target}end`;
}

export function upiHandoff(upiId: string, payee: string, amountPaise: number, device: UpiDevice) {
  const query = upiPaymentQuery(upiId, payee, amountPaise);
  if (!query) return null;
  const standard = `upi://pay?${query}`;
  return {
    standard,
    primary: device === "android-chromium" ? androidPaymentIntent(query) : standard,
    shortcuts: device === "other" ? [] : upiApps.map(app => ({
      name: app.name,
      href: device === "android-chromium" ? androidPaymentIntent(query, app.androidPackage) : `${app.scheme}?${query}`,
    })),
  };
}

export function upiAppHomes(device: UpiDevice) {
  if (device === "other") return [];
  return upiApps.map(app => ({ name: app.name, href: device === "ios" ? app.iosHome : app.androidHome }));
}
