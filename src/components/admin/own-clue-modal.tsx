"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Input, Modal, Spinner, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/utils";

const DEFAULT_SLOTS = 5;
const MAX_SLOTS = 10;

interface ServerClue {
  id: string;
  title: string;
  body: string;
  hint: string | null;
  time_limit_minutes: number | null;
  image_url: string | null;
  shared: boolean;
  progress: null | { status: string; unlocked_at: string | null; deadline_at: string | null; submitted_at: string | null };
}

interface Slot {
  key: string;
  id?: string;
  title: string;
  body: string;
  hint: string;
  minutes: string;
  preview: string | null;
  image: File | null;
  removeImage: boolean;
  hadImage: boolean;
  status: string | null;
  submitted: boolean;
}

let keySeq = 0;
const emptySlot = (): Slot => ({
  key: `n${keySeq++}`,
  title: "",
  body: "",
  hint: "",
  minutes: "",
  preview: null,
  image: null,
  removeImage: false,
  hadImage: false,
  status: null,
  submitted: false,
});

/**
 * One-clue-per-team mode: write the clues THIS team plays, in order (usually 5).
 * The team sees one at a time; uploading the photo for a clue opens the next;
 * the last upload ends its game.
 */
export function OwnClueModal({ team, onClose, onSaved }: { team: { id: string; name: string }; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    api<{ clues: ServerClue[] }>(`/api/admin/teams/${team.id}/own-clue`)
      .then((d) => {
        const own = d.clues.filter((c) => !c.shared);
        const filled: Slot[] = own.map((c) => ({
          key: c.id,
          id: c.id,
          title: /· clue \d+$|'s clue$/.test(c.title) ? "" : c.title,
          body: c.body,
          hint: c.hint ?? "",
          minutes: c.time_limit_minutes ? String(c.time_limit_minutes) : "",
          preview: c.image_url,
          image: null,
          removeImage: false,
          hadImage: Boolean(c.image_url),
          status: c.progress?.status ?? null,
          submitted: Boolean(c.progress?.submitted_at),
        }));
        while (filled.length < DEFAULT_SLOTS) filled.push(emptySlot());
        setSlots(filled);
        if (d.clues.some((c) => c.shared)) {
          toast({ kind: "info", title: "This team used shared clues before", body: "Saving gives it its own clues instead." });
        }
      })
      .catch((e) => toast({ kind: "error", title: (e as Error).message }));
  }, [team.id, toast]);

  const set = (key: string, patch: Partial<Slot>) => setSlots((s) => s?.map((x) => (x.key === key ? { ...x, ...patch } : x)) ?? null);
  const move = (i: number, d: -1 | 1) =>
    setSlots((s) => {
      if (!s) return s;
      const j = i + d;
      if (j < 0 || j >= s.length) return s;
      const n = [...s];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const used = (s: Slot) => Boolean(s.body.trim() || s.title.trim() || s.hint.trim() || s.image || s.id);
  const badMinutes = (s: Slot) => s.minutes.trim() !== "" && !(Number.isInteger(Number(s.minutes)) && Number(s.minutes) >= 1);

  async function save() {
    if (!slots) return;
    setTried(true);
    const list = slots.filter(used);
    if (!list.length) return toast({ kind: "warning", title: "Write at least one clue" });
    const emptyIdx = slots.findIndex((s) => used(s) && !s.body.trim());
    if (emptyIdx >= 0) return toast({ kind: "warning", title: `Clue ${emptyIdx + 1}: write the clue text (or clear the slot)` });
    const minIdx = slots.findIndex((s) => used(s) && badMinutes(s));
    if (minIdx >= 0) return toast({ kind: "warning", title: `Clue ${minIdx + 1}: timer must be whole minutes, or empty` });

    setBusy(true);
    try {
      const r = await api<{ clue_ids: string[] }>(`/api/admin/teams/${team.id}/own-clue`, {
        method: "PUT",
        body: JSON.stringify({
          clues: list.map((s) => ({
            id: s.id,
            title: s.title.trim(),
            body: s.body.trim(),
            hint: s.hint.trim(),
            time_limit_minutes: s.minutes.trim() ? Number(s.minutes) : null,
          })),
        }),
      });
      // pictures, in parallel
      await Promise.all(
        list.map(async (s, i) => {
          const id = r.clue_ids[i];
          if (!id) return;
          if (s.image) {
            const fd = new FormData();
            fd.append("image", s.image);
            await api(`/api/admin/clues/${id}/image`, { method: "POST", body: fd });
          } else if (s.removeImage && s.hadImage) {
            await api(`/api/admin/clues/${id}/image`, { method: "DELETE" });
          }
        }),
      );
      toast({ kind: "success", title: `${list.length} clue${list.length > 1 ? "s" : ""} sent to ${team.name}` });
      onSaved();
      onClose();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const count = slots?.filter(used).length ?? 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Clues for ${team.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!slots}>
            Send {count || ""} clue{count === 1 ? "" : "s"} to team
          </Button>
        </>
      }
    >
      {!slots ? (
        <div className="grid h-32 place-items-center"><Spinner /></div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-slate-400">
            The team sees <b className="text-slate-200">one clue at a time</b>, in this order. Uploading the photo for a clue opens the next; the last upload ends their game. Only this team gets these clues. Empty slots are skipped.
          </p>
          {slots.map((s, i) => {
            const err = tried && used(s) && !s.body.trim();
            return (
              <div key={s.key} className={`rounded-2xl border p-3 ${err ? "border-danger/60" : "border-white/10"} bg-white/[0.02]`}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-neon/10 font-display text-sm font-bold text-neon">{i + 1}</span>
                    {s.submitted ? (
                      <Badge tone="neon">photo uploaded</Badge>
                    ) : s.status === "active" ? (
                      <Badge tone="cyan">team is on this clue</Badge>
                    ) : s.status === "completed" ? (
                      <Badge tone="neon">done</Badge>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => move(i, -1)} disabled={i === 0} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 disabled:opacity-30" aria-label="Move up">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button onClick={() => move(i, 1)} disabled={i === slots.length - 1} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 disabled:opacity-30" aria-label="Move down">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    {slots.length > 1 && (
                      <button onClick={() => setSlots((x) => x?.filter((y) => y.key !== s.key) ?? null)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-danger" aria-label={`Remove clue ${i + 1}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <Textarea value={s.body} onChange={(e) => set(s.key, { body: e.target.value })} rows={3} maxLength={4000} placeholder={`Clue ${i + 1} — what the team reads`} />
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">Timer (minutes)</span>
                    <div className="relative">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={s.minutes}
                        onChange={(e) => set(s.key, { minutes: e.target.value })}
                        placeholder="no timer"
                        className={`pr-12 ${tried && badMinutes(s) ? "border-danger/70" : ""}`}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">min</span>
                    </div>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">Title (optional)</span>
                    <Input value={s.title} onChange={(e) => set(s.key, { title: e.target.value })} maxLength={120} placeholder={`Clue ${i + 1}`} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] text-slate-400">Hint (optional)</span>
                    <Input value={s.hint} onChange={(e) => set(s.key, { hint: e.target.value })} maxLength={1000} placeholder="—" />
                  </label>
                </div>
                <div className="mt-2">
                  {s.preview && !s.removeImage ? (
                    <div className="relative overflow-hidden rounded-xl border border-white/10">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.preview} alt={`Picture for clue ${i + 1}`} className="max-h-36 w-full object-cover" />
                      <button
                        onClick={() => set(s.key, { image: null, preview: null, removeImage: true })}
                        className="absolute right-2 top-2 rounded-lg bg-black/70 p-1.5 text-slate-200 hover:text-danger"
                        aria-label="Remove picture"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => fileRefs.current[s.key]?.click()} className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white">
                      <ImagePlus className="h-4 w-4" /> Add picture (optional)
                    </button>
                  )}
                  <input
                    ref={(el) => {
                      fileRefs.current[s.key] = el;
                    }}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      if (f) set(s.key, { image: f, preview: URL.createObjectURL(f), removeImage: false });
                    }}
                  />
                </div>
              </div>
            );
          })}
          {slots.length < MAX_SLOTS && (
            <Button variant="outline" size="sm" onClick={() => setSlots((x) => [...(x ?? []), emptySlot()])}>
              <Plus className="h-4 w-4" /> Add clue
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}
