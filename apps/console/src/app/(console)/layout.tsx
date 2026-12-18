"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo, ThemeToggle, cx } from "@/components/ui";
import { session, type Staff } from "@/lib/api";

const NAV = [
  { href: "/", label: "Overview", icon: "▦" },
  { href: "/customers", label: "Customers", icon: "◉" },
  { href: "/transactions", label: "Transactions", icon: "⇄" },
  { href: "/ledger", label: "Ledger", icon: "≣" },
  { href: "/kyc", label: "KYC reviews", icon: "✓" },
  { href: "/support", label: "Support", icon: "✉" },
  { href: "/flags", label: "Feature flags", icon: "⚑" },
  { href: "/audit", label: "Audit log", icon: "◷" },
];

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [staff, setStaff] = useState<Staff | null>(null);

  useEffect(() => {
    const s = session.staff();
    if (!session.token() || !s) router.replace("/login");
    else setStaff(s);
  }, [router]);

  if (!staff) return null;

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-sidebar px-3 py-5 text-sidebar-ink md:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <Logo className="h-8 w-8" />
          <div>
            <p className="text-[15px] font-semibold leading-tight">Ruwa</p>
            <p className="text-xs text-sidebar-muted">Staff console</p>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cx(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition",
                  active ? "bg-brand font-medium text-on-brand" : "text-sidebar-ink/85 hover:bg-white/10",
                )}
              >
                <span aria-hidden className="w-4 text-center">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="rounded-xl bg-white/5 px-3 py-3 text-xs">
          <p className="font-medium">{staff.name}</p>
          <p className="text-sidebar-muted">{staff.email}</p>
          <p className="mt-1 inline-block rounded bg-white/10 px-1.5 py-0.5 capitalize">{staff.role}</p>
          <button
            onClick={() => {
              session.clear();
              router.replace("/login");
            }}
            className="mt-3 block text-sidebar-muted hover:text-white"
          >
            Sign out
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-bg/90 px-6 backdrop-blur">
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand-ink">
              <span aria-hidden>●</span> Sandbox · Nigeria
            </span>
          </div>
          <ThemeToggle />
        </header>
        <main className="mx-auto max-w-[1280px] px-6 py-8">{children}</main>
      </div>
    </div>
  );
}
