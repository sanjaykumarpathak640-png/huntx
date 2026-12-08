"use client";
import { useEffect, useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Spinner, Textarea } from "@/components/ui";
import { useToast } from "@/components/toast";
import { api } from "@/lib/utils";

interface OwnClue {
  clue: null | { id: string; title: string; body: string; hint: string | null; time_limit_minutes: number | null; image_url: string | null };
  shared: boolean;
  other_clues: boolean;
  progress: null | { status: string; deadline_at: string | null; submitted_at: string | null };
}

/**
 * One-photo mode: write (or edit) the single clue this team plays.
 * Text, optional picture, optional timer. Saving it sends it to the team.
 */
export function OwnClueModal({ team, onClose, onSaved }: { team: { id: string; name: string }; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<OwnClue | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [hint, setHint] = useState("");
  const [minutes, setMinutes] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<OwnClue>(`/api/admin/teams/${team.id}/own-clue`)
      .then((d) => {
        setData(d);
        if (d.clue && !d.shared) {
          setTitle(d.clue.title.endsWith("'s clue") ? "" : d.clue.title);
          setBody(d.clue.body);
          setHint(d.clue.hint ?? "");
          setMinutes(d.clue.time_limit_minutes ? String(d.clue.time_limit_minutes) : "");
          setPreview(d.clue.image_url);
        }
      })
      .catch((e) => toast({ kind: "error", title: (e as Error).message }));
  }, [team.id, toast]);

  function pick(f: File | null) {
    setImage(f);
    setRemoveImage(false);
    if (f) setPreview(URL.createObjectURL(f));
  }

  async function save() {
    const mins = minutes.trim() ? Number(minutes) : null;
    if (mins !== null && (!Number.isInteger(mins) || mins < 1)) return toast({ kind: "warning", title: "Timer must be whole minutes (or empty for no timer)" });
    if (!body.trim()) return toast({ kind: "warning", title: "Write the clue first" });
    setBusy(true);
    try {
      const r = await api<{ clue_id: string }>(`/api/admin/teams/${team.id}/own-clue`, {
        method: "PUT",
        body: JSON.stringify({ title: title.trim(), body: body.trim(), hint: hint.trim(), time_limit_minutes: mins }),
      });
      if (image) {
        const fd = new FormData();
        fd.append("image", image);
        await api(`/api/admin/clues/${r.clue_id}/image`, { method: "POST", body: fd });
      } else if (removeImage) {
        await api(`/api/admin/clues/${r.clue_id}/image`, { method: "DELETE" });
      }
      toast({ kind: "success", title: `Clue sent to ${team.name}` });
      onSaved();
      onClose();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const started = data?.progress && data.progress.status !== "locked";
  return (
    <Modal
      open
      onClose={onClose}
      title={`Clue for ${team.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!data}>
            {data?.clue && !data.shared ? "Save changes" : "Send clue to team"}
          </Button>
        </>
      }
    >
      {!data ? (
        <div className="grid h-32 place-items-center"><Spinner /></div>
      ) : (
        <div className="space-y-4">
          {data.progress?.submitted_at ? (
            <p className="rounded-xl border border-neon/30 bg-neon/5 p-3 text-xs text-neon">This team has already uploaded its photo — its game is over.</p>
          ) : started ? (
            <p className="rounded-xl border border-cyan/30 bg-cyan/5 p-3 text-xs text-cyan">
              The team can see this clue now{data.progress?.deadline_at ? " and its timer is running" : ""}. Changes appear on their phone within seconds.
            </p>
          ) : (
            <p className="text-xs text-slate-500">The team sees this clue as soon as the hunt is live. Only this team gets it.</p>
          )}
          {(data.shared || data.other_clues) && (
            <p className="rounded-xl border border-amber/30 bg-amber/5 p-3 text-xs text-amber">
              This team currently plays {data.other_clues ? "several clues" : "a clue shared with other teams"}. Saving gives it its own single clue instead.
            </p>
          )}
          <Field label="Clue" hint="What the team reads. Riddles, instructions — anything.">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={4000} placeholder="Find the place where…" autoFocus />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Timer (minutes)" hint="Empty = no clue timer.">
              <Input type="number" inputMode="numeric" min={1} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="e.g. 30" />
            </Field>
            <Field label="Title (optional)">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={`${team.name}'s clue`} />
            </Field>
          </div>
          <Field label="Hint (optional)" hint="Teams can open it for a small point penalty.">
            <Input value={hint} onChange={(e) => setHint(e.target.value)} maxLength={1000} />
          </Field>
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-300">Picture (optional)</p>
            {preview && !removeImage ? (
              <div className="relative overflow-hidden rounded-xl border border-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="Clue picture" className="max-h-48 w-full object-cover" />
                <button
                  onClick={() => {
                    setImage(null);
                    setPreview(null);
                    setRemoveImage(true);
                  }}
                  className="absolute right-2 top-2 rounded-lg bg-black/70 p-1.5 text-slate-200 hover:text-danger"
                  aria-label="Remove picture"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <ImagePlus className="h-4 w-4" /> Add picture
              </Button>
            )}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </div>
          {data.progress && <Badge tone="slate">Status: {data.progress.status}</Badge>}
        </div>
      )}
    </Modal>
  );
}
