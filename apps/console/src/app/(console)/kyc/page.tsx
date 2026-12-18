"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, Empty, ErrorNote, Loading, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";

interface Check {
  id: string;
  type: string;
  last4: string;
  status: string;
  reason: string | null;
  createdAt: string;
  userId: string;
  customer: string;
  phone: string;
}

export default function KycPage() {
  const { data, error, setData } = useApi<Check[]>("/kyc");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function decide(id: string, decision: "verified" | "rejected") {
    setBusy(id);
    setActionError(null);
    try {
      setData(await api<Check[]>(`/kyc/${id}/decision`, { method: "POST", body: { decision, reason: decision === "rejected" ? "Details do not match the BVN record" : undefined } }));
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const review = data?.filter((c) => c.status === "manual_review") ?? [];

  return (
    <>
      <PageHeader title="KYC reviews" subtitle={data ? `${review.length} waiting for a decision` : undefined} />
      {(error || actionError) && <ErrorNote message={(error || actionError)!} />}
      <Card>
        {!data ? (
          <Loading />
        ) : data.length === 0 ? (
          <Empty>No identity checks yet.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Check</Th>
                <Th>Status</Th>
                <Th>Note</Th>
                <Th>Submitted</Th>
                <Th right>Decision</Th>
              </tr>
            </thead>
            <tbody>
              {data.slice(0, 40).map((c) => (
                <tr key={c.id} className={c.status === "manual_review" ? "bg-warn-soft/40" : undefined}>
                  <Td>
                    <Link href={`/customers/${c.userId}`} className="font-medium hover:text-brand-ink hover:underline">
                      {c.customer}
                    </Link>
                    <span className="block text-xs text-muted">{c.phone}</span>
                  </Td>
                  <Td className="tabular">
                    {c.type.toUpperCase()} ••••{c.last4}
                  </Td>
                  <Td>
                    <StatusBadge status={c.status} />
                  </Td>
                  <Td className="text-muted">{c.reason ?? "—"}</Td>
                  <Td className="text-muted">{dateTime(c.createdAt)}</Td>
                  <Td right>
                    {c.status === "manual_review" ? (
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" disabled={busy === c.id} onClick={() => decide(c.id, "rejected")}>
                          Reject
                        </Button>
                        <Button disabled={busy === c.id} onClick={() => decide(c.id, "verified")}>
                          Approve
                        </Button>
                      </div>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
