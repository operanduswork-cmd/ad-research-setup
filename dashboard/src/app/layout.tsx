import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { NavLinks, NavPills, type NavItem } from "@/components/NavLinks";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Ad Scout",
  description: "Reverse-engineer an ad, then remake it for your brand.",
};

const NAV: NavItem[] = [
  { href: "/campaigns", label: "Campaigns" },
  { href: "/wizard", label: "Ad Wizard" },
  { href: "/library", label: "Library" },
  { href: "/brands", label: "Brand kits" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {/* 57px tall (56 + 1px rule), as before: AdExplorer's sticky toolbar (top-[53px]) is tuned to it. */}
        <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]">
          <div className="mx-auto flex h-14 max-w-[1400px] items-stretch gap-8 px-4 md:px-8">
            <Link href="/campaigns" className="flex shrink-0 items-center" aria-label="Ad Scout home">
              {/* Your name or logo here (e.g. <img src="/brand/logo.png" ... />) */}
              <span className="text-[15px] font-semibold tracking-tight">Ad Scout</span>
            </Link>
            <nav className="no-scrollbar flex min-w-0 flex-1 items-stretch gap-6 overflow-x-auto">
              <Suspense fallback={<NavPills items={NAV} />}>
                <NavLinks items={NAV} />
              </Suspense>
            </nav>
          </div>
        </header>
        <div className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-8 md:px-8">{children}</div>
      </body>
    </html>
  );
}
