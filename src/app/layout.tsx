import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";

const jakarta = localFont({
  src: "./fonts/plus-jakarta-sans-var.woff2",
  variable: "--font-jakarta",
  weight: "400 800",
  style: "normal",
  display: "swap",
});

const dmSans = localFont({
  src: "./fonts/dm-sans-var.woff2",
  variable: "--font-dm-sans",
  weight: "400 700",
  style: "normal",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-var.woff2",
  variable: "--font-jetbrains-mono",
  weight: "400 700",
  style: "normal",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TradeNotBook — Institutional Trading Journal",
  description:
    "Institutional-grade trading journal, performance analytics, playbook tracker and AI trade review. Multi-account, multi-asset, exact decimal math.",
  icons: {
    icon: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${jakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable} font-sans antialiased bg-background text-foreground`}
      >
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
