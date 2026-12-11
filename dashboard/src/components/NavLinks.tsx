"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string };

/** Full header height, so the active underline (an inset shadow) sits on the header's bottom rule. */
const base = "flex shrink-0 items-center text-sm font-medium transition-colors";
const idle = `${base} text-[var(--muted)] hover:text-[var(--ink)]`;
const active = `${base} text-[var(--ink)] shadow-[inset_0_-2px_0_var(--ink)]`;

/** Links with no active state: the Suspense fallback while the pathname isn't known (prerendering dynamic routes). */
export function NavPills({ items }: { items: NavItem[] }) {
  return (
    <>
      {items.map((n) => (
        <Link key={n.href} href={n.href} className={idle}>{n.label}</Link>
      ))}
    </>
  );
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  // /wizard and /wizard/<job> are the Ad Wizard; old /generations/<id> links redirect there.
  const isActive = (href: string) =>
    path === href || path.startsWith(href + "/") || (href === "/wizard" && path.startsWith("/generations"));
  return (
    <>
      {items.map((n) => {
        const on = isActive(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={on ? active : idle}>
            {n.label}
          </Link>
        );
      })}
    </>
  );
}
