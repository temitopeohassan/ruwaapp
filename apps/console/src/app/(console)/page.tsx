"use client";

import Link from "next/link";
import { BarList, ColumnChart } from "@/components/charts";
import { Card, CardHeader, ErrorNote, Loading, PageHeader, StatTile } from "@/components/ui";
import { useApi } from "@/lib/api";
import { naira, nairaCompact } from "@/lib/format";

interface Overview {
  customers: { total: number; verified: number; newThisWeek: number; frozen: number };
  walletLiabilities: string;
  revenue: { fees: string; commission: string };
  activity: { monthlyActiveMovers: number; successful: number; failed: number; pending: number; volume: string };
  queues: { kycReview: number; openTickets: number };
  daily: { day: string; deposits: string; withdrawals: string; transfers: string; bills: string; count: number }[];
  billMix: { category: string; count: number; amount: string }[];
  ledger: { balanced: boolean; driftedAccounts: number };
}

const BILL_LABEL: Record<string, string> = { airtime: "Airtime", data: "Data", electricity: "Electricity", tv: "Cable TV" };

export default function OverviewPage() {
  const { data, error } = useApi<Overview>("/overview");
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;

  const revenue = BigInt(data.revenue.fees) + BigInt(data.revenue.commission);
  const successRate = data.activity.successful / Math.max(1, data.activity.successful + data.activity.failed);
  const points = data.daily.map((d) => {
    const total = BigInt(d.deposits) + BigInt(d.withdrawals) + BigInt(d.transfers) + BigInt(d.bills);
    return { day: d.day, raw: total.toString(), value: Number(total) / 100, count: d.count };
  });
  const moneyIn = data.daily.reduce((s, d) => s + BigInt(d.deposits), 0n);
  const moneyOut = data.daily.reduce((s, d) => s + BigInt(d.withdrawals) + BigInt(d.bills), 0n);

  return (
    <>
      <PageHeader title="Overview" subtitle="The last 30 days across Ruwa Nigeria" />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          accent="brand"
          label="Monthly active movers"
          value={data.activity.monthlyActiveMovers.toLocaleString()}
          hint="North star: customers with a successful money action"
        />
        <StatTile accent="forest" label="Customer money held" value={nairaCompact(data.walletLiabilities)} hint={naira(data.walletLiabilities)} />
        <StatTile label="30-day volume" value={nairaCompact(data.activity.volume)} hint={`${data.activity.successful.toLocaleString()} successful transactions`} />
        <StatTile label="Revenue (30 days)" value={nairaCompact(revenue)} hint={`Fees ${naira(data.revenue.fees)} · Bills ${naira(data.revenue.commission)}`} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Daily volume"
            subtitle={`Money in ${nairaCompact(moneyIn)} · money out ${nairaCompact(moneyOut)} · successful transactions only`}
          />
          <div className="px-5 pb-5 pt-3">
            <ColumnChart points={points} color="var(--chart-green)" label="Volume" />
          </div>
        </Card>

        <Card>
          <CardHeader title="Bill payments by category" subtitle="Value, last 30 days" />
          <div className="px-5 py-5">
            <BarList
              color="var(--chart-orange)"
              rows={data.billMix.map((b) => ({
                label: BILL_LABEL[b.category] ?? b.category,
                value: Number(b.amount),
                display: nairaCompact(b.amount),
                note: `${b.count} payments`,
              }))}
            />
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="px-5 py-4">
          <p className="text-[13px] text-muted">Customers</p>
          <p className="tabular mt-1 text-2xl font-semibold">{data.customers.total}</p>
          <p className="mt-1 text-xs text-muted">
            {data.customers.verified} verified · {data.customers.newThisWeek} new this week
          </p>
        </Card>
        <Card className="px-5 py-4">
          <p className="text-[13px] text-muted">Success rate</p>
          <p className="tabular mt-1 text-2xl font-semibold">{(successRate * 100).toFixed(1)}%</p>
          <p className="mt-1 text-xs text-muted">
            {data.activity.failed} failed · {data.activity.pending} pending
          </p>
        </Card>
        <Link href="/kyc">
          <Card className="px-5 py-4 transition hover:border-brand">
            <p className="text-[13px] text-muted">Waiting for you</p>
            <p className="tabular mt-1 text-2xl font-semibold">{data.queues.kycReview + data.queues.openTickets}</p>
            <p className="mt-1 text-xs text-muted">
              {data.queues.kycReview} KYC reviews · {data.queues.openTickets} open tickets
            </p>
          </Card>
        </Link>
        <Link href="/ledger">
          <Card className="px-5 py-4 transition hover:border-brand">
            <p className="text-[13px] text-muted">Ledger</p>
            <p className={`mt-1 text-2xl font-semibold ${data.ledger.balanced ? "text-forest-ink" : "text-bad"}`}>
              {data.ledger.balanced ? "✓ Balanced" : "✕ Out of balance"}
            </p>
            <p className="mt-1 text-xs text-muted">{data.ledger.driftedAccounts} accounts drifting from postings</p>
          </Card>
        </Link>
      </div>
    </>
  );
}
