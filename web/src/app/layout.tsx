import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const viewport = {
  themeColor: "#12100F",
};

export const metadata: Metadata = {
  title: {
    default: "Instilify — Creator Commerce OS",
    template: "%s | Instilify",
  },
  description:
    "The AI-Powered Creator Commerce Operating System. Manage discovery, campaigns, contracts, payments, and analytics — all in one platform.",
  keywords: [
    "influencer marketing",
    "creator economy",
    "brand partnerships",
    "campaign management",
    "escrow payments",
    "AI matching",
    "creator CRM",
  ],
  openGraph: {
    title: "Instilify — Creator Commerce OS",
    description: "The AI-Powered Creator Commerce Operating System.",
    type: "website",
    locale: "en_US",
    siteName: "Instilify",
  },
  twitter: {
    card: "summary_large_image",
    title: "Instilify — Creator Commerce OS",
    description: "The AI-Powered Creator Commerce Operating System.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-black text-white antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
