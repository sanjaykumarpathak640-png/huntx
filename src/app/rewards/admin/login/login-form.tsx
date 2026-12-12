"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { rewardsBase } from "@/lib/rewards-host";
import { KeyRound } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/utils";
import { RewardsBrand } from "@/components/rewards/brand";

export function LoginForm() {
  const router = useRouter();
  const denied = useSearchParams().get("denied") === "1";
  // worked out after load so the static HTML matches on both web addresses
  const [base, setBase] = useState("");
  useEffect(() => setBase(rewardsBase(window.location.host)), []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(denied ? "This account is not a Cultural Section organiser." : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ identifier: email.trim(), password, mode: "admin" }) });
      router.replace(`${base}/admin`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <RewardsBrand />
      <form onSubmit={submit} className="mt-8 space-y-4 rounded-3xl border border-white/10 bg-ink-900/80 p-6">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Organiser login</h1>
          <p className="mt-1 text-xs text-slate-400">Use the same admin email and password as the Cultural Section hunt.</p>
        </div>
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        </Field>
        <Field label="Password">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
        {error && <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
        <Button type="submit" loading={busy} className="w-full border-0 bg-gold font-bold text-ink-950 hover:bg-gold-soft">
          <KeyRound className="h-4 w-4" /> Sign in
        </Button>
      </form>
      <a href={base || "/"} className="mt-6 text-center text-xs text-slate-500 hover:text-slate-300">← Winner page</a>
    </main>
  );
}
