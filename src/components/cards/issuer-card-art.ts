import type { CSSProperties } from "react";

/** A dark printed face keeps the lettering legible even on pale issuer colours. */
export function issuerCardArt(from: string, to: string): CSSProperties {
  return {
    backgroundColor: "#152236",
    backgroundImage: [
      "repeating-radial-gradient(ellipse at 108% 112%, transparent 0 13px, rgb(255 255 255 / 0.065) 14px, transparent 15px 22px)",
      `linear-gradient(115deg, color-mix(in srgb, ${from} 27%, #111b29), color-mix(in srgb, ${to} 30%, #0d1825))`,
    ].join(","),
  };
}
