import { z } from "zod";
import type { TripPaymentContact } from "./trips";

export const tripPaymentContactSchema = z.strictObject({
  upiId: z.string().trim().max(255).toLowerCase().refine(
    value => !value || /^[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9.-]*$/.test(value),
    "Enter a UPI ID such as name@bank.",
  ).optional(),
  phone: z.string().trim().max(32)
    .refine(value => !value || /^(?:\+91)?[6-9]\d{9}$/.test(value.replace(/[ ()-]/g, "")),
      "Enter a 10-digit Indian mobile number.")
    .transform(value => value.replace(/[ ()-]/g, "").replace(/^\+91/, "")).optional(),
}).transform(({ upiId, phone }): TripPaymentContact => ({
  ...(upiId && { upiId }), ...(phone && { phone }),
}));
