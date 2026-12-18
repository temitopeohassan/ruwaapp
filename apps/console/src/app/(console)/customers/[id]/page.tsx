"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { TxTable, type Tx } from "@/components/tx-table";
import { Badge, Button, Card, CardHeader, ErrorNote, Input, Loading, StatusBadge } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { date, dateTime, naira, titleCase } from "@/lib/format";

interface Detail {
  profile: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    email: string | null;
    tag: string;
    status: "active" | "frozen";
    createdAt: string;
    kyc: { tier: number; label: string };
    limits: { dailyDebit: string; usedToday: string };
  };
  wallet: { balances: { currency: string; available: string }[]; virtualAccount: { bankName: string; accountNumber: string } | null };
  transactions: Tx[];
  kyc: { id: string; type: string; last4: string; status: string; reason: string | null; createdAt: string }[];
  tickets: { id: string; subject: string; status: string; createdAt: string }[];
  audit: { action: string; actorType: string; createdAt: string }[];
}

export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, setData } = useApi<Detail>(`/customers/${id}`);
  const [reason, setReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const p = data.profile;

  async function setStatus(status: "active" | "frozen") {
    setActionError(null);
    try {
      setData(await api<Detail>(`/customers/${id}/status`, { method: "POST", body: { status, reason } }));
      setReason("");
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <>
      <Link href="/customers" className="text-sm text-muted hover:text-ink">
        ← Customers
      </Link>
      <div className="mb-6 mt-3 flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-forest text-lg font-semibold text-white">
          {p.firstName[0]}
          {p.lastName[0]}
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {p.firstName} {p.lastName}
          </h1>
          <p className="text-sm text-muted">
            @{p.tag} · {p.phone} · joined {date(p.createdAt)}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <StatusBadge status={p.status} />
          <Badge tone={p.kyc.tier ? "good" : "warn"}>{p.kyc.label}</Badge>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="px-5 py-4">
          <p className="text-[13px] text-muted">Naira wallet</p>
          <p className="tabular mt-1 text-3xl font-semibold">{naira(data.wallet.balances[0]?.available)}</p>
          {data.wallet.virtualAccount && (
            <p className="mt-2 text-xs text-muted">
              {data.wallet.virtualAccount.bankName} · <span className="tabular">{data.wallet.virtualAccount.accountNumber}</span>
            </p>
          )}
        </Card>
        <Card className="px-5 py-4">
          <p className="text-[13px] text-muted">Daily limit used</p>
          <p className="tabular mt-1 text-3xl font-semibold">{naira(p.limits.usedToday)}</p>
          <p className="mt-2 text-xs text-muted">of {naira(p.limits.dailyDebit)}</p>
        </Card>
        <Card className="px-5 py-4">
          <p className="text-[13px] text-muted">{p.status === "frozen" ? "Restore account" : "Restrict account"}</p>
          <div className="mt-2 flex gap-2">
            <Input placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} className="min-w-0 flex-1" />
            {p.status === "frozen" ? (
              <Button onClick={() => setStatus("active")} disabled={!reason}>
                Unfreeze
              </Button>
            ) : (
              <Button variant="danger" onClick={() => setStatus("frozen")} disabled={!reason}>
                Freeze
              </Button>
            )}
          </div>
          {actionError && <p className="mt-2 text-xs text-bad">✕ {actionError}</p>}
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Transactions" subtitle="Latest 50" />
        <TxTable items={data.transactions} />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Identity checks" />
          <ul className="divide-y divide-line">
            {data.kyc.length === 0 && <li className="px-5 py-4 text-sm text-muted">No checks yet.</li>}
            {data.kyc.map((k) => (
              <li key={k.id} className="flex items-center justify-between px-5 py-3 text-sm">
                <span>
                  {k.type.toUpperCase()} ••••{k.last4}
                  {k.reason && <span className="block text-xs text-muted">{k.reason}</span>}
                </span>
                <StatusBadge status={k.status} />
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Support tickets" />
          <ul className="divide-y divide-line">
            {data.tickets.length === 0 && <li className="px-5 py-4 text-sm text-muted">No tickets.</li>}
            {data.tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/support/${t.id}`} className="flex items-center justify-between px-5 py-3 text-sm hover:bg-surface-2">
                  {t.subject}
                  <StatusBadge status={t.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Activity" subtitle="From the audit log" />
          <ul className="max-h-72 divide-y divide-line overflow-auto">
            {data.audit.map((a, i) => (
              <li key={i} className="flex items-center justify-between px-5 py-2.5 text-sm">
                <span>{titleCase(a.action)}</span>
                <span className="text-xs text-muted">{dateTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
