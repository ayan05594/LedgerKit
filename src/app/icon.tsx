import { ImageResponse } from "next/og";
import { LedgerKitAppIcon } from "./ledgerkit-app-icon";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(<LedgerKitAppIcon size={size.width} />, { size });
}
