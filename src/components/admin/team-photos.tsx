"use client";
import Link from "next/link";
import { Camera } from "lucide-react";
import { Badge, Spinner, statusTone } from "@/components/ui";
import { useAdminData } from "@/components/admin/admin-context";
import { fmtTime, humanDuration } from "@/lib/utils";
import type { SubmissionRow } from "@/lib/types";

type Sub = SubmissionRow & { url: string | null; thumb_url?: string | null; started_at?: string | null; time_taken_ms?: number | null; clues: { order_index: number; title: string } | null };

/** The team's uploaded photo(s) / video(s), shown on its admin page. */
export function TeamPhotos({ teamId }: { teamId: string }) {
  const { data } = useAdminData<{ submissions: Sub[] }>(`/api/admin/submissions?team=${teamId}`);
  if (!data) return <div className="grid h-24 place-items-center"><Spinner /></div>;
  const subs = data.submissions;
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
        <figure key={s.id} className="overflow-hidden rounded-xl border border-white/10 bg-black/30">
          {s.url && (s.media_kind ?? "photo") === "video" ? (
            <video src={s.url} controls playsInline className="max-h-80 w-full bg-black" />
          ) : s.url ? (
            <a href={s.url} target="_blank" rel="noreferrer" title="Open full size">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.url} alt={`Photo by the team for ${s.clues?.title ?? "its clue"}`} className="max-h-80 w-full object-contain" />
            </a>
          ) : (
            <div className="grid h-40 place-items-center text-xs text-slate-500">File unavailable</div>
          )}
          {s.time_taken_ms != null && (
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/5 bg-neon/5 px-3 py-2">
              <span className="font-mono text-base font-bold text-neon">⏱ {humanDuration(s.time_taken_ms)}</span>
              <span className="text-[11px] text-slate-400">
                {fmtTime(s.started_at ?? null)} → {fmtTime(s.created_at)}
              </span>
            </div>
          )}
          <figcaption className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-slate-400">
            <span>
              {fmtTime(s.created_at)}
              {s.is_late && <span className="ml-1 text-amber">· late</span>}
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={statusTone[s.status]}>{s.status.replace("_", " ")}</Badge>
              <Link href="/admin/submissions" className="text-cyan hover:underline">Review</Link>
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
