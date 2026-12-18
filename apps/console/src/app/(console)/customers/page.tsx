"use client";

import Link from "next/link";
import { useState } from "react";
import { Card, Empty, ErrorNote, Input, Loading, PageHeader, StatusBadge, Table, Td, Th, Badge } from "@/components/ui";
import { useApi } from "@/lib/api";
import { date, naira } from "@/lib/format";

interface Customer {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  tag: string;
  status: string;
  kycTier: number;
  balance: string;
  createdAt: string;
}

export default function CustomersPage() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const { data, error } = useApi<{ items: Customer[]; total: number }>(`/customers?limit=100${q ? `&search=${encodeURIComponent(q)}` : ""}`);

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle={data ? `${data.total} customers` : undefined}
        action={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQ(search);
            }}
          >
            <Input placeholder="Search name, phone or tag" value={search} onChange={(e) => setSearch(e.target.value)} className="w-72" />
          </form>
        }
      />
      {error && <ErrorNote message={error} />}
      <Card>
        {!data ? (
          <Loading />
        ) : data.items.length === 0 ? (
          <Empty>No customers match.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Phone</Th>
                <Th>KYC</Th>
                <Th>Status</Th>
                <Th right>Balance</Th>
                <Th>Joined</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2">
                  <Td>
                    <Link href={`/customers/${c.id}`} className="flex items-center gap-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-soft text-xs font-semibold text-forest-ink">
                        {c.firstName[0]}
                        {c.lastName[0]}
                      </span>
                      <span>
                        <span className="block font-medium">
                          {c.firstName} {c.lastName}
                        </span>
                        <span className="text-xs text-muted">@{c.tag}</span>
                      </span>
                    </Link>
                  </Td>
                  <Td className="tabular text-muted">{c.phone}</Td>
                  <Td>{c.kycTier === 0 ? <Badge tone="warn">◷ Unverified</Badge> : <Badge tone="good">Tier {c.kycTier}</Badge>}</Td>
                  <Td>
                    <StatusBadge status={c.status} />
                  </Td>
                  <Td right>{naira(c.balance)}</Td>
                  <Td className="text-muted">{date(c.createdAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
