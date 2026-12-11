"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Camera, Check, Copy, MapPin, Plus, Trash2, UserPlus } from "lucide-react";
import { Button, Field, Input } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api, cn } from "@/lib/utils";

const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

export function JoinForms({
  registrationOpen,
  closedReason,
  eventName,
  configured,
  query = {},
}: {
  /** ?tab= / ?code= / ?expired= from the link (read on the server by the Join page) */
  query?: { tab?: string; code?: string; expired?: string };
  registrationOpen: boolean;
  closedReason: "ended" | "closed" | "none" | null;
  eventName: string | null;
  configured: boolean;
}) {
  const qrCode = clean(query.code ?? "");
  const wantsCode = query.tab === "code" || qrCode.length > 0;
  // New visitors land on "New team" while sign-ups are open; a QR / ?tab=code opens the code form.
  const [tab, setTab] = useState<"code" | "register">(query.tab === "register" || (!wantsCode && registrationOpen) ? "register" : "code");
  const [expired, setExpired] = useState(query.expired === "1");

  return (
    <div className="animate-rise">
      <p className="hud-label">{eventName ?? "Shoot Your Short"}</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-white">{tab === "code" ? "Enter your team code" : "Create your team"}</h1>
      <p className="mt-2 text-sm text-slate-400">
        {tab === "code"
          ? "Your team code for THIS event. Every member uses the same code."
          : "Takes 20 seconds. Each event needs a new registration — you'll get a fresh team code to share with your teammates."}
      </p>
      {expired && (
        <p className="mt-4 rounded-xl border border-amber/30 bg-amber/10 p-3 text-xs text-amber">
          Your old team code was for an earlier event. Every new event needs a fresh registration — create your team again below to get a new code.
        </p>
      )}
      {!configured && (
        <p className="mt-4 rounded-xl border border-amber/30 bg-amber/10 p-3 text-xs text-amber">Backend not configured yet.</p>
      )}

      <div className="mt-6 grid grid-cols-2 rounded-xl border border-white/10 bg-ink-900/70 p-1 text-sm">
        <button onClick={() => setTab("code")} className={cn("rounded-lg py-2.5 transition", tab === "code" ? "bg-white/10 text-white" : "text-slate-500")}>
          I have a code
        </button>
        <button
          onClick={() => setTab("register")}
          className={cn("rounded-lg py-2.5 transition", tab === "register" ? "bg-white/10 text-white" : "text-slate-400")}
        >
          New team
        </button>
      </div>

      <div className="glass mt-4 p-5">
        {tab === "code" ? (
          <CodeForm
            initial={qrCode}
            onOldCode={() => {
              setExpired(true);
              setTab("register");
            }}
          />
        ) : registrationOpen ? <RegisterForm /> : <RegistrationClosed reason={closedReason} onCode={() => setTab("code")} />}
      </div>
    </div>
  );
}

function CodeForm({ initial, onOldCode }: { initial: string; onOldCode: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState(initial);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoTried = useRef(false);

  async function go(c = code) {
    if (c.length !== 6) return toast({ kind: "warning", title: "Team code has 6 characters" });
    setLoading(true);
    try {
      const r = await api<{ redirect: string; team: string }>("/api/auth/code", { method: "POST", body: JSON.stringify({ code: c }) });
      toast({ kind: "success", title: `Welcome, ${r.team}!` });
      router.replace(r.redirect);
      router.refresh();
    } catch (err) {
      setLoading(false);
      if ((err as Error & { status?: number }).status === 410) {
        setCode("");
        onOldCode();
        return;
      }
      toast({ kind: "error", title: (err as Error).message });
      inputRef.current?.focus();
    }
  }

  // Scanned a QR code → log straight in.
  useEffect(() => {
    if (initial.length === 6 && !autoTried.current) {
      autoTried.current = true;
      go(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      className="space-y-5"
    >
      <div className="relative" onClick={() => inputRef.current?.focus()}>
        <input
          ref={inputRef}
          value={code}
          onChange={(e) => setCode(clean(e.target.value))}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          autoFocus
          aria-label="Team code"
          className="absolute inset-0 h-full w-full cursor-text opacity-0"
        />
        <div className="grid grid-cols-6 gap-2" aria-hidden>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className={cn(
                "grid h-14 place-items-center rounded-xl border bg-ink-900 font-mono text-2xl font-bold text-white transition sm:h-16",
                i === code.length ? "border-neon shadow-neon" : code[i] ? "border-cyan/40" : "border-white/10",
              )}
            >
              {code[i] ?? ""}
            </div>
          ))}
        </div>
      </div>
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading} disabled={code.length !== 6}>
        Enter hunt <ArrowRight className="h-4 w-4" />
      </Button>
      <p className="text-center text-xs text-slate-500">Don&apos;t have a code? Ask your team leader, scan the team QR, or create a new team.</p>
    </form>
  );
}

function RegisterForm() {
  const router = useRouter();
  const toast = useToast();
  const [teamName, setTeamName] = useState("");
  const [leaderName, setLeaderName] = useState("");
  const [leaderPhone, setLeaderPhone] = useState("");
  const [members, setMembers] = useState<{ name: string; phone: string }[]>([{ name: "", phone: "" }]);
  const [consent, setConsent] = useState(true);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<{ name: string; join_code: string; pending: boolean; signedIn: boolean } | null>(null);
  const [going, setGoing] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!consent) return toast({ kind: "warning", title: "Please accept the notice" });
    setLoading(true);
    try {
      const r = await api<{ pending: boolean; signed_in?: boolean; team: { name: string; join_code: string } }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          teamName,
          leaderName,
          leaderPhone,
          members: members.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), phone: m.phone.trim() })),
          consent: true,
        }),
      });
      setDone({ ...r.team, pending: r.pending, signedIn: r.signed_in !== false });
    } catch (err) {
      const d = (err as Error & { data?: { issues?: string[] } }).data;
      toast({ kind: "error", title: (err as Error).message, body: d?.issues?.join(" · ") });
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div className="text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-neon/15 text-neon">
          <Check className="h-6 w-6" />
        </div>
        <p className="mt-3 font-display text-lg font-semibold text-white">{done.pending ? `Team ${done.name} registered!` : `Team ${done.name} is ready!`}</p>
        {done.pending && (
          <p className="mt-2 rounded-xl border border-amber/30 bg-amber/10 p-3 text-xs text-amber">
            ⏳ Your registration has been sent to the organisers. You can enter the hunt page now — the game opens for your team as soon as an organiser approves it.
          </p>
        )}
        <p className="mt-4 hud-label">Your team code</p>
        <p className="mt-1 font-mono text-4xl font-bold tracking-[0.3em] text-neon">{done.join_code}</p>
        <p className="mt-2 text-xs text-slate-400">Share this code with your teammates. They just type it on the Join page.</p>
        <div className="mt-5 grid gap-2">
          <Button
            onClick={() => {
              navigator.clipboard?.writeText(done.join_code);
              toast({ kind: "success", title: "Code copied" });
            }}
          >
            <Copy className="h-4 w-4" /> Copy code
          </Button>
          <Button
            variant="primary"
            size="lg"
            loading={going}
            onClick={async () => {
              if (!done.signedIn) {
                setGoing(true);
                try {
                  await api("/api/auth/code", { method: "POST", body: JSON.stringify({ code: done.join_code }) });
                } catch (e) {
                  setGoing(false);
                  return toast({ kind: "error", title: (e as Error).message, body: "Your team is saved. Use your code on the Join page." });
                }
              }
              router.replace("/hunt");
              router.refresh();
            }}
          >
            Go to hunt <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Team name">
        <Input value={teamName} onChange={(e) => setTeamName(e.target.value)} required minLength={2} maxLength={48} placeholder="Pixel Hunters" />
      </Field>
      <Field label="Your name (team leader)">
        <Input value={leaderName} onChange={(e) => setLeaderName(e.target.value)} required minLength={2} placeholder="Full name" autoComplete="name" />
      </Field>
      <Field label="Your mobile number" hint="Organisers call this number if needed.">
        <Input
          value={leaderPhone}
          onChange={(e) => setLeaderPhone(e.target.value.replace(/[^\d+\s-]/g, ""))}
          required
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          pattern="\+?[0-9 \-]{10,16}"
          placeholder="98765 43210"
        />
      </Field>
      <div>
        <span className="mb-1.5 block text-xs font-medium text-slate-400">Teammates</span>
        <div className="space-y-2">
          {members.map((m, i) => (
            <div key={i} className="flex gap-2">
              <Input
                value={m.name}
                onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                placeholder={`Member ${i + 2} name`}
                className="min-w-0 flex-[3]"
              />
              <Input
                value={m.phone}
                onChange={(e) => setMembers(members.map((x, j) => (j === i ? { ...x, phone: e.target.value.replace(/[^\d+\s-]/g, "") } : x)))}
                placeholder="Mobile"
                type="tel"
                inputMode="tel"
                className="min-w-0 flex-[2]"
              />
              {members.length > 1 && (
                <Button type="button" variant="ghost" onClick={() => setMembers(members.filter((_, j) => j !== i))} aria-label="Remove">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
        {members.length < 5 && (
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setMembers([...members, { name: "", phone: "" }])}>
            <Plus className="h-3.5 w-3.5" /> Add teammate
          </Button>
        )}
      </div>
      <label className="flex cursor-pointer gap-3 rounded-xl border border-white/10 bg-ink-900/60 p-3 text-xs text-slate-400">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-[#39ff88]" />
        <span>
          OK to share our <MapPin className="inline h-3 w-3 text-cyan" /> live location with the organisers while the hunt is live, to use <Camera className="inline h-3 w-3 text-cyan" /> the camera and microphone on the capture screen, and to alert the organisers when we leave the hunt page.
        </span>
      </label>
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading}>
        <UserPlus className="h-4 w-4" /> Register team
      </Button>
    </form>
  );
}

function RegistrationClosed({ reason, onCode }: { reason: "ended" | "closed" | "none" | null; onCode: () => void }) {
  const text =
    reason === "ended"
      ? { title: "This event is over", body: "The organisers haven't opened the next hunt yet. New teams can sign up as soon as they set the new dates." }
      : reason === "none"
        ? { title: "No hunt is open yet", body: "The organisers haven't set up an event yet. Check back soon." }
        : reason === "closed"
          ? { title: "Sign-ups are closed", body: "The organisers have closed team registration. Ask them for your team code." }
          : { title: "Registration isn't available", body: "The site is not connected yet. Please try again later." };
  return (
    <div className="text-center">
      <p className="font-display text-lg font-semibold text-white">{text.title}</p>
      <p className="mt-2 text-sm text-slate-400">{text.body}</p>
      <Button className="mt-5 w-full" onClick={onCode}>
        I already have a team code
      </Button>
    </div>
  );
}
