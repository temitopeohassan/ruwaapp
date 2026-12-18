"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Card, Empty, ErrorNote, Loading, PageHeader, Select, StatusBadge, Table, Td, Th } from "@/components/ui";
import { useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";

interface Ticket {
  id: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  customer: string;
  messages: number;
  updatedAt: string;
}

export default function SupportPage() {
  const [status, setStatus] = useState("");
  const { data, error } = useApi<Ticket[]>(`/tickets${status ? `?status=${status}` : ""}`);
  return (
    <>
      <PageHeader
        title="Support"
        subtitle="Customer conversations"
        action={
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All tickets</option>
            <option value="open">Open</option>
            <option value="pending_customer">Awaiting customer</option>
            <option value="resolved">Resolved</option>
          </Select>
        }
      />
      {error && <ErrorNote message={error} />}
      <Card>
        {!data ? (
          <Loading />
        ) : data.length === 0 ? (
          <Empty>No tickets.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Subject</Th>
                <Th>Customer</Th>
                <Th>Category</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th>Updated</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((t) => (
                <tr key={t.id} className="hover:bg-surface-2">
                  <Td>
                    <Link href={`/support/${t.id}`} className="font-medium hover:text-brand-ink hover:underline">
                      {t.subject}
                    </Link>
                    <span className="block text-xs text-muted">{t.messages} messages</span>
                  </Td>
                  <Td>{t.customer}</Td>
                  <Td className="capitalize text-muted">{t.category}</Td>
                  <Td>
                    <Badge tone={t.priority === "high" || t.priority === "urgent" ? "brand" : "neutral"}>{t.priority}</Badge>
                  </Td>
                  <Td>
                    <StatusBadge status={t.status} />
                  </Td>
                  <Td className="text-muted">{dateTime(t.updatedAt)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
