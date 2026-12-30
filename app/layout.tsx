import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./globals.css";

const display = localFont({ src: "./fonts/anybody.woff2", weight: "800", variable: "--display" });
const text = localFont({ src: "./fonts/next.woff2", weight: "200 800", variable: "--text" });
const mono = localFont({ src: "./fonts/mono.woff2", weight: "400", variable: "--mono", preload: false });

export const metadata: Metadata = {
  title: "Thousand Bad Days",
  description:
    "Tests the code your agent writes on bad API replies, before you let it run on its own. Try it in your browser.",
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#2747c4" },
    { media: "(prefers-color-scheme: dark)", color: "#16235e" },
  ],
};

/**
 * The editor runs any code people type, so nothing here may reach another site. The workers start from
 * blobs, which makes this policy theirs too. Next needs its inline scripts, and the replay needs eval.
 */
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src blob:",
].join("; ");

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable} ${mono.variable}`}>
      <head>
        <meta httpEquiv="Content-Security-Policy" content={POLICY} />
      </head>
      <body>{children}</body>
    </html>
  );
}
