"use client";
import { useEffect, useState } from "react";
import { Copy, Gift, Loader2, LogOut, Phone, Trophy, User } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api, fmtTime } from "@/lib/utils";
import { RewardsBrand } from "@/components/rewards/brand";
import { ScratchCard } from "@/components/rewards/scratch-card";
import { Confetti } from "@/components/rewards/confetti";

interface Voucher {
  id: string;
  winner_name: string;
  competition: string;
  position: number | null;
  code: string;
  revealed: boolean;
  revealed_at: string | null;
  claimed: boolean;
  claimed_at: string | null;
  reward: string | null;
  note: string | null;
}

const PLACE: Record<number, { medal: string; label: string; ring: string }> = {
  1: { medal: "🥇", label: "1st place", ring: "ring-gold/60" },
  2: { medal: "🥈", label: "2nd place", ring: "ring-slate-300/50" },
  3: { medal: "🥉", label: "3rd place", ring: "ring-amber-700/60" },
};

const SAVE_KEY = "cw-winner";

export function WinnerApp() {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vouchers, setVouchers] = useState<Voucher[] | null>(null);
  const [party, setParty] = useState(0);

  // Same browser tab coming back (refresh): reopen their vouchers.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? "null") as { name: string; phone: string } | null;
      if (saved?.name && saved.phone) {
        setName(saved.name);
        setPhone(saved.phone);
        find(saved.name, saved.phone, true);
      }
    } catch {
      /* storage unavailable */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function find(n = name, p = phone, quiet = false) {
    setError(null);
    if (!n.trim()) return setError("Enter your name.");
    if (p.replace(/\D/g, "").length < 10) return setError("Enter your 10-digit mobile number.");
    setBusy(true);
    try {
      const r = await api<{ vouchers: Voucher[] }>("/api/rewards/find", { method: "POST", body: JSON.stringify({ name: n, phone: p }) });
      setVouchers(r.vouchers);
      try {
        sessionStorage.setItem(SAVE_KEY, JSON.stringify({ name: n, phone: p }));
      } catch {
        /* ignore */
      }
    } catch (e) {
      if (!quiet) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    try {
      sessionStorage.removeItem(SAVE_KEY);
    } catch {
      /* ignore */
    }
    setVouchers(null);
    setName("");
    setPhone("");
  }

  const update = (v: Voucher) => setVouchers((list) => list?.map((x) => (x.id === v.id ? v : x)) ?? null);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pb-10 pt-6">
      {party > 0 && <Confetti key={party} />}
      <header className="flex items-center justify-between">
        <RewardsBrand small={Boolean(vouchers)} />
        {vouchers && (
          <button onClick={signOut} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-400 hover:bg-white/5 hover:text-white">
            <LogOut className="h-3.5 w-3.5" /> Exit
          </button>
        )}
      </header>

      {!vouchers ? (
        <section className="mt-10 animate-rise">
          <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-gold/10 ring-1 ring-gold/40">
            <Trophy className="h-10 w-10 text-gold" />
          </div>
          <h1 className="mt-5 text-center font-display text-3xl font-bold text-white">Congratulations, winner!</h1>
          <p className="mx-auto mt-2 max-w-sm text-center text-sm text-slate-400">
            Enter the name and mobile number you gave the Cultural Section to open your reward voucher.
          </p>

          <form
            className="mt-8 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              find();
            }}
          >
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-300">Your name</span>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ayush Kumar" autoComplete="name" className="h-12 pl-9 text-base" maxLength={120} />
              </div>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-300">Mobile number</span>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ""))}
                  placeholder="10-digit mobile number"
                  inputMode="tel"
                  autoComplete="tel"
                  className="h-12 pl-9 text-base tracking-wide"
                  maxLength={16}
                />
              </div>
            </label>
            {error && <p className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
            <Button type="submit" size="lg" loading={busy} className="h-12 w-full border-0 bg-gold text-base font-bold text-ink-950 hover:bg-gold-soft">
              <Gift className="h-5 w-5" /> Open my reward
            </Button>
          </form>
          <p className="mt-6 text-center text-xs text-slate-500">Only winners announced by the Cultural Section can open a voucher.</p>
        </section>
      ) : (
        <section className="mt-8 space-y-5">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-gold">Your reward{vouchers.length > 1 ? "s" : ""}</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white">Well done, {vouchers[0].winner_name.split(" ")[0]}! 🎉</h1>
          </div>
          {vouchers.map((v) => (
            <VoucherCard key={v.id} v={v} name={name} phone={phone} onUpdate={update} onCelebrate={() => setParty((p) => p + 1)} toast={toast} />
          ))}
          <p className="text-center text-xs text-slate-500">Show this screen at the Cultural Section desk to collect your reward.</p>
        </section>
      )}
    </main>
  );
}

function VoucherCard({
  v,
  name,
  phone,
  onUpdate,
  onCelebrate,
  toast,
}: {
  v: Voucher;
  name: string;
  phone: string;
  onUpdate: (v: Voucher) => void;
  onCelebrate: () => void;
  toast: ReturnType<typeof useToast>;
}) {
  const [opening, setOpening] = useState(false);
  const place = v.position ? PLACE[v.position] : null;

  async function reveal() {
    if (v.revealed || opening) return;
    setOpening(true);
    try {
      const r = await api<{ voucher: Voucher }>("/api/rewards/reveal", { method: "POST", body: JSON.stringify({ id: v.id, name, phone }) });
      onUpdate(r.voucher);
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setOpening(false);
    }
  }

  const prize = (
    <div className="flex min-h-[170px] flex-col items-center justify-center gap-2 bg-gradient-to-br from-ink-800 to-ink-900 p-6 text-center">
      {v.reward ? (
        <>
          <Gift className="h-8 w-8 text-gold" />
          <p className="text-[11px] uppercase tracking-[0.2em] text-slate-400">You won</p>
          <p className="font-display text-2xl font-bold leading-snug text-gold-soft">{v.reward}</p>
          {v.note && <p className="text-xs text-slate-400">{v.note}</p>}
        </>
      ) : (
        <Loader2 className="h-7 w-7 animate-spin text-gold" />
      )}
    </div>
  );

  return (
    <article className={`overflow-hidden rounded-3xl border border-gold/25 bg-ink-900/80 shadow-[0_0_40px_-12px_rgba(245,196,81,0.35)] ring-1 ${place?.ring ?? "ring-transparent"}`}>
      <div className="flex items-center justify-between gap-3 border-b border-white/5 px-5 py-4">
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-semibold text-white">{v.competition || "Cultural Section"}</p>
          <p className="text-xs text-slate-400">{place ? place.label : "Winner"} · {v.winner_name}</p>
        </div>
        <span className="text-4xl" aria-hidden>{place?.medal ?? "🏆"}</span>
      </div>

      <div className="p-4">
        {v.revealed ? (
          <div className="overflow-hidden rounded-2xl">{prize}</div>
        ) : (
          <ScratchCard
            onStart={reveal}
            onDone={() => {
              if (!v.revealed) reveal();
              onCelebrate();
            }}
          >
            {prize}
          </ScratchCard>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 px-5 py-3">
        <button
          onClick={() => {
            navigator.clipboard?.writeText(v.code).then(
              () => toast({ kind: "success", title: "Voucher code copied" }),
              () => {},
            );
          }}
          className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5 font-mono text-sm tracking-wider text-white hover:bg-white/10"
          title="Copy voucher code"
        >
          {v.code} <Copy className="h-3.5 w-3.5 text-slate-400" />
        </button>
        {v.claimed ? (
          <span className="rounded-full bg-neon/10 px-3 py-1 text-xs font-semibold text-neon">✓ Collected {v.claimed_at ? `· ${fmtTime(v.claimed_at)}` : ""}</span>
        ) : v.revealed ? (
          <span className="rounded-full bg-gold/10 px-3 py-1 text-xs font-semibold text-gold">Ready to collect</span>
        ) : (
          <span className="text-xs text-slate-500">Scratch to reveal</span>
        )}
      </div>
    </article>
  );
}
