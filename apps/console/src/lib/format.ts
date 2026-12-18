import { formatMinor } from "@ruwa/money";

export const naira = (minor: string | number | bigint | null | undefined) => formatMinor(BigInt(minor ?? 0), "NGN");

/** Compact naira for tiles and axes: ₦1.2m, ₦850k. */
export function nairaCompact(minor: string | number | bigint) {
  const n = Number(BigInt(minor)) / 100;
  if (Math.abs(n) >= 1e9) return `₦${(n / 1e9).toFixed(1)}bn`;
  if (Math.abs(n) >= 1e6) return `₦${(n / 1e6).toFixed(1)}m`;
  if (Math.abs(n) >= 1e3) return `₦${Math.round(n / 1e3)}k`;
  return `₦${Math.round(n)}`;
}

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const date = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

export const TX_LABEL: Record<string, string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
  bill_payment: "Bill payment",
  reversal: "Reversal",
};

export const titleCase = (s: string) => s.replace(/[_.]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
