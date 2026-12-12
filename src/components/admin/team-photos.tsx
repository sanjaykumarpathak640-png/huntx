"use client";
import Link from "next/link";
import { Camera, Clock, Download, Timer } from "lucide-react";
import { Badge, Spinner, statusTone } from "@/components/ui";
import { useAdmin, useAdminData } from "@/components/admin/admin-context";
import { fmtTime, humanDuration } from "@/lib/utils";
import type { SubmissionRow } from "@/lib/types";

type Sub = SubmissionRow & {
  url: string | null;
  thumb_url?: string | null;
  started_at?: string | null;
  time_taken_ms?: number | null;
  clues: { order_index: number; title: string } | null;
};

interface OwnClue {
  id: string;
  title: string;
  body: string;
  progress: null | { status: string; unlocked_at: string | null; submitted_at: string | null };
}

/**
 * The team's results: in own-clues mode one row per clue, in the team's
 * order, with its photo/video and how long that clue took, plus the total.
 * Otherwise just the team's uploads.
 */
export function TeamPhotos({ teamId }: { teamId: string }) {
  const { settings } = useAdmin();
  const own = Boolean(settings?.one_photo_mode);
  const { data } = useAdminData<{ submissions: Sub[] }>(`/api/admin/submissions?team=${teamId}`);
  const { data: clueData } = useAdminData<{ clues: OwnClue[] }>(own ? `/api/admin/teams/${teamId}/own-clue` : null);

  if (!data || (own && !clueData)) return <div className="grid h-24 place-items-center"><Spinner /></div>;
  const subs = data.submissions;

  if (own && clueData && clueData.clues.length) {
    const clues = clueData.clues;
    const firstStart = clues
      .map((c) => c.progress?.unlocked_at)
      .filter((t): t is string => Boolean(t))
      .sort()[0];
    const uploads = clues.map((c) => c.progress?.submitted_at).filter((t): t is string => Boolean(t));
    const done = uploads.length === clues.length;
    const total = firstStart && done ? Date.parse([...uploads].sort().at(-1)!) - Date.parse(firstStart) : null;

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-sm">
          <span className="font-semibold text-white">
            {uploads.length}/{clues.length} clues done
          </span>
          {total !== null ? (
            <Badge tone="neon">
              <Timer className="mr-1 inline h-3.5 w-3.5" /> Total {humanDuration(total)}
            </Badge>
          ) : firstStart ? (
            <span className="text-xs text-slate-400">started {fmtTime(firstStart)}</span>
          ) : (
            <span className="text-xs text-slate-500">not started yet</span>
          )}
        </div>
        {clues.map((c, i) => {
          const mine = subs.filter((x) => x.clue_id === c.id);
          const s = mine.find((x) => x.status !== "rejected") ?? mine[0];
          const took = c.progress?.unlocked_at && c.progress.submitted_at ? Date.parse(c.progress.submitted_at) - Date.parse(c.progress.unlocked_at) : null;
          return (
            <div key={c.id} className="overflow-hidden rounded-xl border border-white/10 bg-black/20">
              <div className="flex items-start justify-between gap-3 px-3 py-2">
                <p className="min-w-0 text-sm">
                  <span className="mr-1.5 font-semibold text-neon">#{i + 1}</span>
                  <span className="text-slate-300">{c.body.length > 90 ? `${c.body.slice(0, 90)}…` : c.body}</span>
                </p>
                {took !== null ? (
                  <span className="shrink-0 rounded-full bg-neon/10 px-2 py-0.5 font-mono text-xs text-neon">
                    <Clock className="mr-1 inline h-3 w-3" />
                    {humanDuration(took)}
                  </span>
                ) : (
                  <span className="shrink-0 whitespace-nowrap">
                    {c.progress?.status === "active" ? <Badge tone="cyan">on this clue</Badge> : <Badge tone="slate">locked</Badge>}
                  </span>
                )}
              </div>
              {s ? <Media s={s} /> : null}
            </div>
          );
        })}
      </div>
    );
  }

  if (!subs.length) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-500">
        <Camera className="h-4 w-4" /> No photo uploaded yet.
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {subs.map((s) => (
        <div key={s.id} className="overflow-hidden rounded-xl border border-white/10 bg-black/30">
          <Media s={s} />
        </div>
      ))}
    </div>
  );
}

function Media({ s }: { s: Sub }) {
  return (
    <figure>
      {s.url && (s.media_kind ?? "photo") === "video" ? (
        <video src={s.url} controls playsInline preload="metadata" className="max-h-80 w-full bg-black" />
      ) : s.url ? (
        <a href={s.url} target="_blank" rel="noreferrer" title="Open full size">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={s.thumb_url ?? s.url} alt={`Team upload for ${s.clues?.title ?? "its clue"}`} loading="lazy" decoding="async" className="max-h-80 w-full bg-black object-contain" />
        </a>
      ) : (
        <div className="grid h-32 place-items-center text-xs text-slate-500">File unavailable</div>
      )}
      <figcaption className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-slate-400">
        <span>
          {fmtTime(s.created_at)}
          {s.is_late && <span className="ml-1 text-amber">· late</span>}
        </span>
        <span className="flex items-center gap-2">
          <Badge tone={statusTone[s.status]}>{s.status.replace("_", " ")}</Badge>
          {s.url && (
            <a href={s.url} download className="text-slate-400 hover:text-white" title="Download">
              <Download className="h-4 w-4" />
            </a>
          )}
          <Link href="/admin/submissions" className="text-cyan hover:underline">Review</Link>
        </span>
      </figcaption>
    </figure>
  );
}
