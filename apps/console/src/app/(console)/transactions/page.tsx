"use client";

import { useState } from "react";
import { TxTable, type Tx } from "@/components/tx-table";
import { Button, Card, ErrorNote, Input, Loading, PageHeader, Select } from "@/components/ui";
import { useApi } from "@/lib/api";

const PAGE = 25;

export default function TransactionsPage() {
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
  if (status) params.set("status", status);
  if (type) params.set("type", type);
  if (q) params.set("search", q);
  const { data, error } = useApi<{ items: Tx[]; total: number }>(`/transactions?${params}`);

  return (
    <>
      <PageHeader title="Transactions" subtitle="Every customer-facing money movement" />
      {/* Filters sit in one row above the table. */}
      <div className="mb-4 flex flex-wrap gap-2">
        <Select
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">All types</option>
          <option value="deposit">Deposits</option>
          <option value="withdrawal">Withdrawals</option>
          <option value="transfer_out">Transfers</option>
          <option value="bill_payment">Bill payments</option>
        </Select>
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setOffset(0);
          }}
        >
          <option value="">All statuses</option>
          <option value="successful">Successful</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
        </Select>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search);
            setOffset(0);
          }}
        >
          <Input placeholder="Reference or customer" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        </form>
      </div>
      {error && <ErrorNote message={error} />}
      <Card>
        {!data ? <Loading /> : <TxTable items={data.items} showCustomer />}
        {data && data.total > PAGE && (
          <div className="flex items-center justify-between px-5 py-3 text-sm text-muted">
            <span>
              {offset + 1}–{Math.min(offset + PAGE, data.total)} of {data.total}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>
                Previous
              </Button>
              <Button variant="secondary" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
