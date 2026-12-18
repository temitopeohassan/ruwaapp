"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Input, Logo, ThemeToggle } from "@/components/ui";
import { api, session, type Staff } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string; staff: Staff }>("/auth/login", { method: "POST", body: { email, password } });
      session.save(res.token, res.staff);
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-ink lg:flex">
        <div className="flex items-center gap-3">
          <Logo className="h-10 w-10" />
          <span className="text-xl font-semibold">Ruwa</span>
        </div>
        <div>
          <p className="max-w-md text-3xl font-semibold leading-tight">Everyday money for Nigerians, run with care.</p>
          <p className="mt-4 max-w-md text-sidebar-muted">
            Customers, payments, the ledger and support in one place. Every action here is recorded in the audit log.
          </p>
        </div>
        <div className="absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-brand/20 blur-2xl" aria-hidden />
        <p className="text-xs text-sidebar-muted">Restricted to Ruwa staff.</p>
      </div>
      <div className="flex flex-col">
        <div className="flex justify-end p-6">
          <ThemeToggle />
        </div>
        <form onSubmit={submit} className="m-auto w-full max-w-sm px-6 pb-16">
          <Logo className="mb-6 h-10 w-10 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight">Sign in to the console</h1>
          <p className="mt-1 text-sm text-muted">Use your Ruwa staff account.</p>
          <label className="mt-8 block text-sm font-medium">
            Work email
            <Input className="mt-1.5 w-full" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="mt-4 block text-sm font-medium">
            Password
            <Input
              className="mt-1.5 w-full"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {error && (
            <p className="mt-4 text-sm text-bad" role="alert">
              ✕ {error}
            </p>
          )}
          <Button type="submit" className="mt-6 w-full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </div>
  );
}
