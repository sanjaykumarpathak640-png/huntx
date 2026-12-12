"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Gift, LogOut, MessageCircle, Pencil, Plus, RotateCcw, Search, Trash2, Trophy, Undo2 } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, Spinner, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api, fmtTime } from "@/lib/utils";
import { RewardsBrand } from "@/components/rewards/brand";

interface Voucher {
  id: string;
  winner_name: string;
  phone: string;
  competition: string;
  position: number | null;
  reward: string;
  note: string | null;
  code: string;
  revealed_at: string | null;
  claimed_at: string | null;
  created_at: string;
}

type Filter = "all" | "new" | "scratched" | "given";
const MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
const PLACE_LABEL: Record<number, string> = { 1: "1st", 2: "2nd", 3: "3rd" };

export function RewardsAdmin({ base, email, canEdit, initial = null }: { base: string; email: string; canEdit: boolean; initial?: Voucher[] | null }) {
  const toast = useToast();
  const [list, setList] = useState<Voucher[] | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Voucher | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ vouchers: Voucher[] }>("/api/rewards/admin");
      setList(r.vouchers);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!initial) load(); // the server already sent the list with the page
    const id = setInterval(() => document.visibilityState === "visible" && load(), 15000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const stats = useMemo(() => {
    const l = list ?? [];
    return { total: l.length, scratched: l.filter((v) => v.revealed_at).length, given: l.filter((v) => v.claimed_at).length };
  }, [list]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (list ?? []).filter((v) => {
      if (filter === "new" && v.revealed_at) return false;
      if (filter === "scratched" && (!v.revealed_at || v.claimed_at)) return false;
      if (filter === "given" && !v.claimed_at) return false;
      if (!term) return true;
      return [v.winner_name, v.phone, v.competition, v.reward, v.code].some((s) => s.toLowerCase().includes(term));
    });
  }, [list, q, filter]);

  async function act(v: Voucher, action: "mark_given" | "unmark_given" | "reset_scratch") {
    try {
      const r = await api<{ voucher: Voucher }>(`/api/rewards/admin/${v.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
      setList((l) => l?.map((x) => (x.id === v.id ? r.voucher : x)) ?? null);
      toast({ kind: "success", title: action === "mark_given" ? `Marked as given to ${v.winner_name}` : "Updated" });
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    }
  }

  async function remove(v: Voucher) {
    try {
      await api(`/api/rewards/admin/${v.id}`, { method: "DELETE" });
      setList((l) => l?.filter((x) => x.id !== v.id) ?? null);
      toast({ kind: "success", title: `Removed ${v.winner_name}` });
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    }
  }

  function share(v: Voucher) {
    const site = `${window.location.origin}${base || ""}`;
    const place = v.position ? `${PLACE_LABEL[v.position]} place` : "a prize";
    const text = `🎉 Congratulations ${v.winner_name}! You won ${place}${v.competition ? ` in ${v.competition}` : ""} — Cultural Section, IIT Patna.\n\nOpen your reward voucher here: ${site}\nEnter your name and this mobile number, then scratch the card. 🏆`;
    window.open(`https://wa.me/91${v.phone}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = `${base}/admin/login`;
  }

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <RewardsBrand small />
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="hidden sm:inline">{email}</span>
          <Button size="sm" variant="ghost" onClick={signOut}>
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-3 gap-3">
        <StatBox label="Winners" value={stats.total} />
        <StatBox label="Scratched" value={stats.scratched} tone="text-gold" />
        <StatBox label="Reward given" value={stats.given} tone="text-neon" />
      </section>

      <section className="mt-6 flex flex-wrap items-center gap-2">
        {canEdit && (
          <Button onClick={() => setAdding(true)} className="border-0 bg-gold font-bold text-ink-950 hover:bg-gold-soft">
            <Plus className="h-4 w-4" /> Add winners
          </Button>
        )}
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, number, competition, code…" className="pl-9" />
        </div>
        <div className="flex rounded-xl border border-white/10 p-0.5 text-xs">
          {(
            [
              ["all", "All"],
              ["new", "Not opened"],
              ["scratched", "Scratched"],
              ["given", "Given"],
            ] as [Filter, string][]
          ).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded-lg px-2.5 py-1.5 ${filter === k ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}>
              {l}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-4 space-y-3">
        {error ? (
          <p className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm text-danger">{error}</p>
        ) : !list ? (
          <div className="grid h-40 place-items-center"><Spinner /></div>
        ) : shown.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center">
            <Trophy className="mx-auto h-10 w-10 text-gold/60" />
            <p className="mt-3 font-display text-lg text-white">{list.length ? "No winners match" : "No winners yet"}</p>
            <p className="mt-1 text-sm text-slate-400">{list.length ? "Try another search or filter." : "Add the top 3 of a competition with “Add winners”."}</p>
          </div>
        ) : (
          shown.map((v) => (
            <WinnerRow
              key={v.id}
              v={v}
              canEdit={canEdit}
              onGive={() => act(v, "mark_given")}
              onUngive={() => act(v, "unmark_given")}
              onReset={() => act(v, "reset_scratch")}
              onEdit={() => setEditing(v)}
              onDelete={() => remove(v)}
              onShare={() => share(v)}
            />
          ))
        )}
      </section>

      {adding && (
        <AddWinners
          onClose={() => setAdding(false)}
          onSaved={(added) => {
            setList((l) => [...added, ...(l ?? [])]);
            setAdding(false);
          }}
        />
      )}
      {editing && (
        <EditWinner
          v={editing}
          onClose={() => setEditing(null)}
          onSaved={(v) => {
            setList((l) => l?.map((x) => (x.id === v.id ? v : x)) ?? null);
            setEditing(null);
          }}
        />
      )}
    </main>
  );
}

function StatBox({ label, value, tone = "text-white" }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-ink-900/70 p-4 text-center">
      <p className={`font-display text-3xl font-bold ${tone}`}>{value}</p>
      <p className="mt-1 text-[11px] uppercase tracking-wider text-slate-400">{label}</p>
    </div>
  );
}

function WinnerRow({
  v,
  canEdit,
  onGive,
  onUngive,
  onReset,
  onEdit,
  onDelete,
  onShare,
}: {
  v: Voucher;
  canEdit: boolean;
  onGive: () => void;
  onUngive: () => void;
  onReset: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onShare: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <article className="rounded-2xl border border-white/10 bg-ink-900/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="text-3xl leading-none" aria-hidden>{v.position ? MEDAL[v.position] : "🏆"}</span>
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold text-white">{v.winner_name}</p>
            <p className="text-xs text-slate-400">
              +91 {v.phone} · {v.competition || "—"}
              {v.position ? ` · ${PLACE_LABEL[v.position]} place` : ""}
            </p>
            <p className="mt-2 flex items-start gap-1.5 text-sm text-gold-soft">
              <Gift className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> {v.reward}
            </p>
            {v.note && <p className="mt-1 text-xs text-slate-500">{v.note}</p>}
          </div>
        </div>
        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          {v.claimed_at ? (
            <Badge tone="neon">Given · {fmtTime(v.claimed_at)}</Badge>
          ) : v.revealed_at ? (
            <Badge tone="amber">Scratched · {fmtTime(v.revealed_at)}</Badge>
          ) : (
            <Badge tone="slate">Not opened yet</Badge>
          )}
          <span className="font-mono text-xs tracking-wider text-slate-400">{v.code}</span>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-white/5 pt-3">
        <Button size="sm" variant="outline" onClick={onShare} title="Send the link on WhatsApp">
          <MessageCircle className="h-4 w-4" /> Send on WhatsApp
        </Button>
        {canEdit &&
          (v.claimed_at ? (
            <Button size="sm" variant="ghost" onClick={onUngive}>
              <Undo2 className="h-4 w-4" /> Undo given
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={onGive}>
              <CheckCircle2 className="h-4 w-4" /> Mark reward given
            </Button>
          ))}
        {canEdit && (
          <>
            <Button size="sm" variant="ghost" onClick={onEdit}>
              <Pencil className="h-4 w-4" /> Edit
            </Button>
            {v.revealed_at && (
              <Button size="sm" variant="ghost" onClick={onReset} title="Cover the card again (winner can scratch again)">
                <RotateCcw className="h-4 w-4" /> Re-cover card
              </Button>
            )}
            {confirmDelete ? (
              <>
                <Button size="sm" variant="danger" onClick={onDelete}>
                  <Trash2 className="h-4 w-4" /> Yes, delete
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)} className="text-slate-400 hover:text-danger">
                <Trash2 className="h-4 w-4" /> Delete
              </Button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

interface Row {
  winner_name: string;
  phone: string;
  reward: string;
  position: string; // "1" | "2" | "3" | ""
}

const emptyRow = (position: string): Row => ({ winner_name: "", phone: "", reward: "", position });

function rowProblem(r: Row) {
  if (!r.winner_name.trim()) return "name";
  if (r.phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "").length !== 10) return "phone";
  if (!r.reward.trim()) return "reward";
  return null;
}

function AddWinners({ onClose, onSaved }: { onClose: () => void; onSaved: (v: Voucher[]) => void }) {
  const toast = useToast();
  const [competition, setCompetition] = useState("");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([emptyRow("1"), emptyRow("2"), emptyRow("3")]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof Row, val: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  const used = (r: Row) => Boolean(r.winner_name.trim() || r.phone.trim() || r.reward.trim());

  async function save() {
    setTried(true);
    const filled = rows.filter(used);
    if (!filled.length) return toast({ kind: "warning", title: "Fill in at least one winner" });
    const badIdx = rows.findIndex((r) => used(r) && rowProblem(r));
    if (badIdx >= 0) {
      const what = rowProblem(rows[badIdx]);
      return toast({
        kind: "warning",
        title: `Winner ${badIdx + 1}: ${what === "phone" ? "enter a 10-digit mobile number" : what === "name" ? "enter the name" : "write the reward"}`,
      });
    }
    setBusy(true);
    try {
      const r = await api<{ vouchers: Voucher[] }>("/api/rewards/admin", {
        method: "POST",
        body: JSON.stringify({
          winners: filled.map((w) => ({
            winner_name: w.winner_name.trim(),
            phone: w.phone,
            reward: w.reward.trim(),
            position: w.position ? Number(w.position) : null,
            competition: competition.trim(),
            note: note.trim(),
          })),
        }),
      });
      toast({ kind: "success", title: `${r.vouchers.length} winner${r.vouchers.length > 1 ? "s" : ""} added 🎉` });
      onSaved(r.vouchers);
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
      setBusy(false);
    }
  }

  const bad = (r: Row, k: "name" | "phone" | "reward") => tried && used(r) && rowProblem(r) === k;
  const errCls = "border-danger/70 focus:border-danger";

  return (
    <Modal
      open
      onClose={onClose}
      title="Add winners"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy} className="border-0 bg-gold font-bold text-ink-950 hover:bg-gold-soft">
            Save {rows.filter(used).length || ""} winner{rows.filter(used).length === 1 ? "" : "s"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Competition / event" hint="e.g. Solo Singing, Rangoli, Shoot Your Shot">
          <Input value={competition} onChange={(e) => setCompetition(e.target.value)} maxLength={120} autoFocus placeholder="Competition name" />
        </Field>
        {rows.map((r, i) => (
          <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.02] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-white">Winner {i + 1}</p>
              <div className="flex items-center gap-2">
                <Select value={r.position} onChange={(e) => set(i, "position", e.target.value)} className="h-8 w-auto py-0 text-xs">
                  <option value="1">🥇 1st</option>
                  <option value="2">🥈 2nd</option>
                  <option value="3">🥉 3rd</option>
                  <option value="">🏆 Other</option>
                </Select>
                {rows.length > 1 && (
                  <button onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-danger" aria-label={`Remove winner ${i + 1}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input value={r.winner_name} onChange={(e) => set(i, "winner_name", e.target.value)} placeholder="Winner name" maxLength={120} className={bad(r, "name") ? errCls : ""} />
              <Input value={r.phone} onChange={(e) => set(i, "phone", e.target.value)} placeholder="Mobile number" inputMode="tel" maxLength={16} className={bad(r, "phone") ? errCls : ""} />
            </div>
            <Input className={`mt-2 ${bad(r, "reward") ? errCls : ""}`} value={r.reward} onChange={(e) => set(i, "reward", e.target.value)} placeholder="Reward, e.g. ₹500 Amazon voucher" maxLength={500} />
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => setRows((x) => [...x, emptyRow("")])} disabled={rows.length >= 50}>
          <Plus className="h-4 w-4" /> Add another winner
        </Button>
        <Field label="Note for winners (optional)" hint="Shown after scratching, e.g. where to collect.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Collect from the Cultural Section office, 5–7 pm." />
        </Field>
        <p className="text-xs text-slate-500">Empty rows are skipped. Each winner gets their own voucher code.</p>
      </div>
    </Modal>
  );
}

function EditWinner({ v, onClose, onSaved }: { v: Voucher; onClose: () => void; onSaved: (v: Voucher) => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    winner_name: v.winner_name,
    phone: v.phone,
    competition: v.competition,
    position: v.position ? String(v.position) : "",
    reward: v.reward,
    note: v.note ?? "",
  });
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const r = await api<{ voucher: Voucher }>(`/api/rewards/admin/${v.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "update", ...f, position: f.position ? Number(f.position) : null }),
      });
      toast({ kind: "success", title: "Saved" });
      onSaved(r.voucher);
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${v.winner_name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy} className="border-0 bg-gold font-bold text-ink-950 hover:bg-gold-soft">Save</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Winner name"><Input value={f.winner_name} onChange={(e) => setF({ ...f, winner_name: e.target.value })} /></Field>
        <Field label="Mobile number"><Input value={f.phone} inputMode="tel" onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Competition"><Input value={f.competition} onChange={(e) => setF({ ...f, competition: e.target.value })} /></Field>
        <Field label="Position">
          <Select value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })}>
            <option value="">—</option>
            <option value="1">🥇 1st</option>
            <option value="2">🥈 2nd</option>
            <option value="3">🥉 3rd</option>
          </Select>
        </Field>
        <Field label="Reward" className="sm:col-span-2"><Input value={f.reward} onChange={(e) => setF({ ...f, reward: e.target.value })} /></Field>
        <Field label="Note (optional)" className="sm:col-span-2"><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      {v.revealed_at && <p className="mt-3 text-xs text-amber">This winner already scratched the card — they will see the new reward next time they open it.</p>}
    </Modal>
  );
}
