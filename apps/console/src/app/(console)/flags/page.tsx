"use client";

import { useState } from "react";
import { Card, ErrorNote, Loading, PageHeader, cx } from "@/components/ui";
import { api, useApi } from "@/lib/api";

interface Flag {
  key: string;
  country: string;
  enabled: boolean;
  description: string;
}

const GROUPS: { prefix: string; title: string }[] = [
  { prefix: "wallet", title: "Wallets" },
  { prefix: "funding", title: "Money in" },
  { prefix: "withdrawals", title: "Money out" },
  { prefix: "transfers", title: "Money out" },
  { prefix: "bills", title: "Bill payments" },
  { prefix: "fx", title: "Later releases" },
  { prefix: "lending", title: "Later releases" },
  { prefix: "pools", title: "Later releases" },
];

export default function FlagsPage() {
  const { data, error, setData } = useApi<Flag[]>("/flags");
  const [actionError, setActionError] = useState<string | null>(null);

  async function toggle(f: Flag) {
    setActionError(null);
    try {
      setData(await api<Flag[]>("/flags", { method: "POST", body: { key: f.key, country: f.country, enabled: !f.enabled } }));
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const titles = [...new Set(GROUPS.map((g) => g.title))];

  return (
    <>
      <PageHeader title="Feature flags" subtitle="Switch services on or off per country. Changes apply immediately and are audited." />
      {actionError && <ErrorNote message={actionError} />}
      <div className="grid gap-4 lg:grid-cols-2">
        {titles.map((title) => {
          const prefixes = GROUPS.filter((g) => g.title === title).map((g) => g.prefix);
          const flags = data.filter((f) => prefixes.includes(f.key.split(".")[0]!));
          return (
            <Card key={title}>
              <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold">{title}</h2>
              <ul className="divide-y divide-line">
                {flags.map((f) => (
                  <li key={f.key + f.country} className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <div>
                      <p className="text-sm font-medium">{f.description}</p>
                      <p className="font-mono text-xs text-muted">
                        {f.country} · {f.key}
                      </p>
                    </div>
                    <button
                      role="switch"
                      aria-checked={f.enabled}
                      aria-label={f.description}
                      onClick={() => toggle(f)}
                      className={cx("relative h-6 w-11 shrink-0 rounded-full transition", f.enabled ? "bg-forest" : "bg-line")}
                    >
                      <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", f.enabled ? "left-[22px]" : "left-0.5")} />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </>
  );
}
