import "./global.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Provider } from "@/components/provider";
import { description, siteUrl, title } from "@/lib/site";

export const metadata: Metadata = {
  title: { default: title, template: "%s | katha" },
  description,
  metadataBase: siteUrl ? new URL(siteUrl) : null,
  openGraph: {
    siteName: "katha",
    type: "website",
    images: siteUrl
      ? [{ url: "/og.png", width: 1200, height: 630, alt: "katha, written कथा, over a timeline" }]
      : [],
  },
  twitter: { card: siteUrl ? "summary_large_image" : "summary" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
