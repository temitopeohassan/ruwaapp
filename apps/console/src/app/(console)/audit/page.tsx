"use client";

import { Badge, Card, ErrorNote, Loading, PageHeader, Table, Td, Th } from "@/components/ui";
import { useApi } from "@/lib/api";
import { dateTime, titleCase } from "@/lib/format";

interface AuditRow {
  id: number;
  actorType: string;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export default function AuditPage() {
  const { data, error } = useApi<AuditRow[]>("/audit");
  return (
    <>
      <PageHeader title="Audit log" subtitle="Append-only record of sign-ins, money movements and staff actions" />
      {error && <ErrorNote message={error} />}
      <Card>
        {!data ? (
          <Loading />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th>Target</Th>
                <Th>Details</Th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap text-muted">{dateTime(r.createdAt)}</Td>
                  <Td>
                    <Badge tone={r.actorType === "staff" ? "brand" : r.actorType === "system" ? "neutral" : "good"}>{r.actorType}</Badge>{" "}
                    <span className="ml-1">{r.actorName ?? "—"}</span>
                  </Td>
                  <Td className="font-medium">{titleCase(r.action)}</Td>
                  <Td className="font-mono text-xs text-muted">{r.targetType ? `${r.targetType}/${r.targetId?.slice(0, 8)}` : "—"}</Td>
                  <Td className="max-w-80 truncate font-mono text-xs text-muted">{Object.keys(r.data).length ? JSON.stringify(r.data) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
