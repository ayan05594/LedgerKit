"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Analytics } from "@vercel/analytics/next";
import { TooltipProvider } from "@/components/ui/primitives";
import { ThemeProvider } from "@/components/theme-provider";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            // Show API failures immediately instead of extending a serverless
            // database timeout with an automatic second attempt.
            retry: false,
            staleTime: 15_000,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={client}>
      <ThemeProvider><TooltipProvider>{children}</TooltipProvider></ThemeProvider>
    </QueryClientProvider>
  );
}

export function AppAnalytics() {
  return <Analytics beforeSend={event => ({ ...event, url: event.url.split("#")[0] })} />;
}
