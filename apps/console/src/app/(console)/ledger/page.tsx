"use client";

import { useState } from "react";
import { Badge, Button, Card, CardHeader, ErrorNote, Loading, PageHeader, Table, Td, Th } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { dateTime, naira, titleCase } from "@/lib/format";

interface Ledger {
  trialBalance: { balanced: boolean; driftedAccounts: unknown[]; groups: { type: string; currency: string; accounts: number; balance: string }[] };
  systemAccounts: { code: string; name: string; type: string; currency: string; balance: string }[];
  recentEntries: { id: string; kind: string; description: string; createdAt: string; postings: { account: string; amount: string }[] }[];
}

/** Credit-normal accounts show their balance negated so the number reads naturally. */
const natural = (type: string, balance: string) => (type === "asset" || type === "expense" ? BigInt(balance) : -BigInt(balance));

const shortAccount = (code: string) => (code.includes(":wallet:") ? `Customer wallet ·${code.slice(-6)}` : code.replace("NGN:", ""));

export default function LedgerPage() {
  const { data, error, reload } = useApi<Ledger>("/ledger");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function reconcile() {
    setRunning(true);
    try {
      const r = await api<{ pending: { checked: number; settled: number } }>("/reconciliation/run", { method: "POST" });
      setResult(`Checked ${r.pending.checked} pending, settled ${r.pending.settled}.`);
      await reload();
    } catch (e) {
      setResult((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const tb = data.trialBalance;

  return (
    <>
      <PageHeader
        title="Ledger"
        subtitle="Double-entry, append-only. The source of truth for every balance."
        action={
          <div className="flex items-center gap-3">
            {result && <span className="text-sm text-muted">{result}</span>}
            <Button onClick={reconcile} disabled={running}>
              {running ? "Running…" : "Run reconciliation"}
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="px-5 py-4">
          <p className="text-[13px] text-muted">Trial balance</p>
          <p className={`mt-1 text-2xl font-semibold ${tb.balanced ? "text-forest-ink" : "text-bad"}`}>{tb.balanced ? "✓ Sums to zero" : "✕ Out of balance"}</p>
          <p className="mt-1 text-xs text-muted">
            {tb.driftedAccounts.length === 0 ? "Every cached balance matches its postings" : `${tb.driftedAccounts.length} accounts drifting`}
          </p>
        </Card>
        {tb.groups
          .filter((g) => g.type === "liability" || g.type === "asset")
          .map((g) => (
            <Card key={g.type + g.currency} className="px-5 py-4">
              <p className="text-[13px] text-muted">
                {titleCase(g.type)} · {g.currency}
              </p>
              <p className="tabular mt-1 text-2xl font-semibold">{naira(natural(g.type, g.balance))}</p>
              <p className="mt-1 text-xs text-muted">{g.accounts} {g.accounts === 1 ? "account" : "accounts"}</p>
            </Card>
          ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader title="System accounts" />
          <Table>
            <thead>
              <tr>
                <Th>Account</Th>
                <Th>Type</Th>
                <Th right>Balance</Th>
              </tr>
            </thead>
            <tbody>
              {data.systemAccounts.map((a) => (
                <tr key={a.code}>
                  <Td>
                    <span className="block font-medium">{a.name}</span>
                    <span className="font-mono text-xs text-muted">{a.code}</span>
                  </Td>
                  <Td>
                    <Badge>{a.type}</Badge>
                  </Td>
                  <Td right>{naira(natural(a.type, a.balance))}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader title="Recent journal entries" subtitle="Debits positive, credits negative" />
          <ul className="max-h-[560px] divide-y divide-line overflow-auto">
            {data.recentEntries.map((e) => (
              <li key={e.id} className="px-5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium">{e.description}</p>
                  <span className="shrink-0 text-xs text-muted">{dateTime(e.createdAt)}</span>
                </div>
                <p className="font-mono text-[11px] text-muted">{e.kind}</p>
                <div className="mt-2 grid gap-0.5">
                  {e.postings.map((p, i) => (
                    <div key={i} className="flex justify-between font-mono text-xs">
                      <span className={BigInt(p.amount) > 0n ? "" : "pl-6"}>{shortAccount(p.account)}</span>
                      <span className="tabular">
                        {BigInt(p.amount) > 0n ? "Dr " : "Cr "}
                        {naira(BigInt(p.amount) > 0n ? p.amount : -BigInt(p.amount))}
                      </span>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
