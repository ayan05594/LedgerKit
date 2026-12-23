import type { Metadata, Viewport } from "next";
import { ThemedToaster } from "@/components/theme-provider";
import { themeBootstrap, themeColors } from "@/lib/theme";
import { AppAnalytics, Providers } from "@/components/providers";
import { AppShell } from "@/components/shell/app-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "LedgerKit — spend and rewards",
  description:
    "Track spending across your Indian credit cards, see what each one actually earned after caps, and chase down every refund and reimbursement.",
  applicationName: "LedgerKit",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "LedgerKit",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content={themeColors.light} suppressHydrationWarning />
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
        {/* Loaded over the network when available; falls back to the system
            grotesque stack declared in globals.css otherwise. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <Providers>
          <AppShell>{children}</AppShell>
          <ThemedToaster />
        </Providers>
        <AppAnalytics />
      </body>
    </html>
  );
}
