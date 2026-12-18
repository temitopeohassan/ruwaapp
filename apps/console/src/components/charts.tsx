"use client";

import { useState } from "react";
import { naira, nairaCompact } from "@/lib/format";

/*
 * Single-series charts only. Dark orange and dark green are not separable for
 * red-green colour-blind readers, so they are never two series in one chart.
 */

export interface DayPoint {
  day: string;
  value: number; // naira (major units) for plotting
  raw: string; // kobo, for exact tooltip
  count?: number;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const shortDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-NG", { day: "numeric", month: "short" });

/** Daily column chart with hover tooltip and a table view. */
export function ColumnChart({ points, color, label }: { points: DayPoint[]; color: string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 720;
  const H = 240;
  const pad = { l: 52, r: 8, t: 12, b: 28 };
  const max = niceMax(Math.max(...points.map((p) => p.value)));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const step = iw / points.length;
  const bw = Math.max(4, step - 4);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const h = hover !== null ? points[hover] : null;

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <button onClick={() => setTable((t) => !t)} className="text-xs font-medium text-brand-ink hover:underline">
          {table ? "Show chart" : "Show table"}
        </button>
      </div>
      {table ? (
        <div className="max-h-64 overflow-auto rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Day</th>
                <th className="px-3 py-2 text-right font-medium">{label}</th>
                <th className="px-3 py-2 text-right font-medium">Transactions</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.day} className="border-t border-line">
                  <td className="px-3 py-1.5">{shortDay(p.day)}</td>
                  <td className="tabular px-3 py-1.5 text-right">{naira(p.raw)}</td>
                  <td className="tabular px-3 py-1.5 text-right">{p.count ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${label} per day for the last 30 days`} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => {
              const y = pad.t + ih - (t / max) * ih;
              return (
                <g key={t}>
                  <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
                  <text x={pad.l - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
                    {nairaCompact(BigInt(Math.round(t * 100)))}
                  </text>
                </g>
              );
            })}
            {points.map((p, i) => {
              const bh = (p.value / max) * ih;
              const x = pad.l + i * step + (step - bw) / 2;
              const y = pad.t + ih - bh;
              const r = Math.min(4, bw / 2, bh);
              return (
                <g key={p.day}>
                  {bh > 0 && (
                    <path
                      d={`M${x},${pad.t + ih} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${pad.t + ih} Z`}
                      fill={color}
                      opacity={hover === null || hover === i ? 1 : 0.45}
                    />
                  )}
                  {/* Hit target is the full column slot, larger than the mark. */}
                  <rect x={pad.l + i * step} y={pad.t} width={step} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
                  {i % 5 === 0 && (
                    <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                      {shortDay(p.day)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {h && hover !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
              style={{ left: `${((pad.l + hover * step + step / 2) / W) * 100}%` }}
            >
              <p className="font-medium">{shortDay(h.day)}</p>
              <p className="tabular mt-0.5 flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: color }} />
                {naira(h.raw)}
              </p>
              {h.count !== undefined && <p className="text-muted">{h.count} transactions</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars, direct-labelled, single colour. */
export function BarList({ rows, color }: { rows: { label: string; value: number; display: string; note?: string }[]; color: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="group" title={`${r.label}: ${r.display}${r.note ? ` · ${r.note}` : ""}`}>
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span>{r.label}</span>
            <span className="tabular font-medium">{r.display}</span>
          </div>
          <div className="h-2 rounded-full bg-surface-2">
            <div className="h-2 rounded-full transition-all group-hover:brightness-110" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
          {r.note && <p className="mt-1 text-xs text-muted">{r.note}</p>}
        </li>
      ))}
    </ul>
  );
}
