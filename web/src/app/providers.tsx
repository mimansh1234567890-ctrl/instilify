"use client";

import { ThemeProvider } from "next-themes";

/**
 * The site is a marketing page for the Instilify app — it has no signed-in
 * state and fetches nothing, so the only provider it needs is the theme.
 *
 * A QueryClientProvider used to sit here for a web dashboard that duplicated
 * the mobile app. That dashboard is gone; the product itself lives on iOS and
 * Android, and this page's job is to explain it and send people to the stores.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      {children}
    </ThemeProvider>
  );
}
