"use client";

import { useEffect, useState } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cx("rounded-2xl border border-line bg-surface", className)}>{children}</section>;
}

export function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
      <div>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Button({
  variant = "primary",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-brand text-on-brand hover:brightness-105",
        variant === "secondary" && "border border-line bg-surface text-ink hover:bg-surface-2",
        variant === "danger" && "bg-bad text-white hover:brightness-110",
        variant === "ghost" && "text-muted hover:bg-surface-2 hover:text-ink",
        className,
      )}
    />
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        "h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30",
        props.className,
      )}
    />
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cx(
        "h-9 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink focus:border-brand focus:outline-none",
        props.className,
      )}
    />
  );
}

const TONES = {
  good: "bg-forest-soft text-forest-ink",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  neutral: "bg-surface-2 text-muted",
  brand: "bg-brand-soft text-brand-ink",
} as const;

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", TONES[tone])}>
      {children}
    </span>
  );
}

const STATUS: Record<string, { tone: keyof typeof TONES; icon: string; label?: string }> = {
  successful: { tone: "good", icon: "✓" },
  verified: { tone: "good", icon: "✓" },
  active: { tone: "good", icon: "●" },
  resolved: { tone: "good", icon: "✓" },
  pending: { tone: "warn", icon: "◷" },
  manual_review: { tone: "warn", icon: "◷", label: "Needs review" },
  open: { tone: "brand", icon: "●" },
  pending_customer: { tone: "neutral", icon: "◷", label: "Awaiting customer" },
  failed: { tone: "bad", icon: "✕" },
  rejected: { tone: "bad", icon: "✕" },
  frozen: { tone: "bad", icon: "■" },
  reversed: { tone: "neutral", icon: "↺" },
  closed: { tone: "neutral", icon: "■" },
};

/** Status is never colour alone: each badge has an icon and a word. */
export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { tone: "neutral" as const, icon: "•" };
  const label = s.label ?? status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  return (
    <Badge tone={s.tone}>
      <span aria-hidden>{s.icon}</span>
      {label}
    </Badge>
  );
}

export function StatTile({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  accent?: "brand" | "forest";
}) {
  return (
    <Card className="relative overflow-hidden px-5 py-4">
      {accent && (
        <span className={cx("absolute inset-y-0 left-0 w-1", accent === "brand" ? "bg-brand" : "bg-forest")} aria-hidden />
      )}
      <p className="text-[13px] text-muted">{label}</p>
      <p className="tabular mt-1 text-[26px] font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

export function Table({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  );
}
export function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return (
    <th className={cx("border-b border-line px-5 py-2.5 text-xs font-medium uppercase tracking-wide text-muted", right && "text-right")}>
      {children}
    </th>
  );
}
export function Td({ children, right, className }: { children?: React.ReactNode; right?: boolean; className?: string }) {
  return <td className={cx("border-b border-line px-5 py-3 align-middle", right && "tabular text-right", className)}>{children}</td>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-10 text-center text-sm text-muted">{children}</p>;
}

export function Loading() {
  return <p className="px-5 py-10 text-center text-sm text-muted">Loading…</p>;
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-bad/40 bg-bad-soft px-4 py-3 text-sm text-bad">
      <span aria-hidden>✕ </span>
      {message}
    </div>
  );
}

type ThemeChoice = "light" | "dark" | "system";

export function applyTheme(choice: ThemeChoice) {
  const dark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("ruwa-theme", choice);
}

export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>("system");
  useEffect(() => {
    setChoice((localStorage.getItem("ruwa-theme") as ThemeChoice) ?? "system");
  }, []);
  const options: { value: ThemeChoice; label: string; icon: string }[] = [
    { value: "light", label: "Light", icon: "☀" },
    { value: "dark", label: "Dark", icon: "☾" },
    { value: "system", label: "Auto", icon: "◐" },
  ];
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={choice === o.value}
          onClick={() => {
            setChoice(o.value);
            applyTheme(o.value);
          }}
          className={cx(
            "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition",
            choice === o.value ? "bg-forest text-white" : "text-muted hover:text-ink",
          )}
        >
          <span aria-hidden>{o.icon}</span>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#FF8C00" />
      <path d="M9 23V9h7.2c3.3 0 5.3 1.8 5.3 4.6 0 2.1-1.1 3.6-3 4.2L22 23h-3.9l-3.1-4.8H12.4V23H9Zm3.4-7.7h3.6c1.4 0 2.2-.7 2.2-1.8s-.8-1.8-2.2-1.8h-3.6v3.6Z" fill="#063B17" />
    </svg>
  );
}
