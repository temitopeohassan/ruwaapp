"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Button, Card, ErrorNote, Loading, Select, StatusBadge, cx } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { dateTime } from "@/lib/format";

interface Ticket {
  id: string;
  subject: string;
  status: string;
  category: string;
  userId: string;
  customerName: string;
  customerPhone: string;
  messages: { id: string; author: "customer" | "staff"; body: string; createdAt: string; staffName: string | null }[];
}

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, setData } = useApi<Ticket>(`/tickets/${id}`);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;

  async function send() {
    setBusy(true);
    setActionError(null);
    try {
      setData(await api<Ticket>(`/tickets/${id}/messages`, { method: "POST", body: { body: reply } }));
      setReply("");
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(status: string) {
    try {
      setData(await api<Ticket>(`/tickets/${id}/status`, { method: "POST", body: { status } }));
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  return (
    <>
      <Link href="/support" className="text-sm text-muted hover:text-ink">
        ← Support
      </Link>
      <div className="mb-6 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{data.subject}</h1>
          <p className="mt-1 text-sm text-muted">
            <Link href={`/customers/${data.userId}`} className="hover:underline">
              {data.customerName}
            </Link>{" "}
            · {data.customerPhone} · <span className="capitalize">{data.category}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={data.status} />
          <Select value="" onChange={(e) => e.target.value && setStatus(e.target.value)}>
            <option value="">Change status…</option>
            <option value="open">Open</option>
            <option value="pending_customer">Awaiting customer</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </Select>
        </div>
      </div>

      <Card className="mx-auto max-w-3xl">
        <ul className="space-y-4 px-5 py-6">
          {data.messages.map((m) => (
            <li key={m.id} className={cx("flex", m.author === "staff" && "justify-end")}>
              <div
                className={cx(
                  "max-w-[80%] rounded-2xl px-4 py-3 text-sm",
                  m.author === "staff" ? "rounded-br-sm bg-forest text-white" : "rounded-bl-sm bg-surface-2",
                )}
              >
                <p className="whitespace-pre-wrap">{m.body}</p>
                <p className={cx("mt-1.5 text-xs", m.author === "staff" ? "text-white/70" : "text-muted")}>
                  {m.author === "staff" ? (m.staffName ?? "Ruwa support") : data.customerName} · {dateTime(m.createdAt)}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <div className="border-t border-line p-4">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            placeholder="Write a reply. The customer gets a notification."
            className="w-full resize-none rounded-lg border border-line bg-surface p-3 text-sm focus:border-brand focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-bad">{actionError && `✕ ${actionError}`}</span>
            <Button onClick={send} disabled={!reply.trim() || busy}>
              {busy ? "Sending…" : "Send reply"}
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}
