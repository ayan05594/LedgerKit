import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LedgerKit",
    short_name: "LedgerKit",
    description: "Spending, rewards and money owed in one place.",
    start_url: "/",
    display: "standalone",
    background_color: "#F4F5F7",
    theme_color: "#F4F5F7",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
