"use client";

import Link from "next/link";
import { Empty, StatusBadge, Table, Td, Th } from "@/components/ui";
import { TX_LABEL, dateTime, naira } from "@/lib/format";

export interface Tx {
  id: string;
  type: string;
  status: string;
  amount: string;
  fee: string;
  reference: string;
  narration: string | null;
  counterparty: { name?: string | null; bank?: string | null; biller?: string; customerId?: string };
  createdAt: string;
  customer?: string;
  userId?: string;
}

const isCredit = (t: Tx) => t.type === "deposit" || t.type === "transfer_in";

export function TxTable({ items, showCustomer }: { items: Tx[]; showCustomer?: boolean }) {
  if (items.length === 0) return <Empty>No transactions yet.</Empty>;
  return (
    <Table>
      <thead>
        <tr>
          <Th>Reference</Th>
          {showCustomer && <Th>Customer</Th>}
          <Th>Type</Th>
          <Th>Details</Th>
          <Th>Status</Th>
          <Th right>Amount</Th>
          <Th right>Fee</Th>
          <Th>Time</Th>
        </tr>
      </thead>
      <tbody>
        {items.map((t) => (
          <tr key={t.id} className="hover:bg-surface-2">
            <Td className="font-mono text-xs">{t.reference}</Td>
            {showCustomer && (
              <Td>
                <Link className="hover:text-brand-ink hover:underline" href={`/customers/${t.userId}`}>
                  {t.customer}
                </Link>
              </Td>
            )}
            <Td>{TX_LABEL[t.type] ?? t.type}</Td>
            <Td className="max-w-64 truncate text-muted">
              {t.type === "bill_payment" ? `${t.narration} · ${t.counterparty.customerId}` : [t.counterparty.name, t.counterparty.bank].filter(Boolean).join(" · ") || t.narration}
            </Td>
            <Td>
              <StatusBadge status={t.status} />
            </Td>
            <Td right className={isCredit(t) ? "text-forest-ink" : undefined}>
              {isCredit(t) ? "+" : "−"}
              {naira(t.amount).replace("-", "")}
            </Td>
            <Td right className="text-muted">
              {t.fee !== "0" ? naira(t.fee) : "—"}
            </Td>
            <Td className="whitespace-nowrap text-muted">{dateTime(t.createdAt)}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
