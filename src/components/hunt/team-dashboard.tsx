"use client";
import { CalendarClock, Camera, Check, Clock, Lock, MapPin, Phone, SkipForward, Target, Users, Video } from "lucide-react";
import { Badge, Card, CardHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { TeamState } from "@/lib/types";

const DIFF_TONE = { easy: "neon", medium: "cyan", hard: "amber", insane: "danger" } as const;

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Step({ done, active, label, sub }: { done: boolean; active?: boolean; label: string; sub?: string }) {
  return (
    <li className="flex items-start gap-3">
      <span
        className={cn(
          "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px]",
          done ? "border-neon bg-neon text-ink-950" : active ? "border-amber text-amber" : "border-white/15 text-slate-600",
        )}
      >
        {done ? <Check className="h-3.5 w-3.5" /> : "•"}
      </span>
      <span>
        <span className={cn("block text-sm", done ? "text-slate-200" : active ? "text-amber" : "text-slate-500")}>{label}</span>
        {sub && <span className="block text-xs text-slate-500">{sub}</span>}
      </span>
    </li>
  );
}

/**
 * The team's own dashboard: when and where the hunt is, where the team stands
 * (registered → approved → live), every problem it has to solve (titles appear
 * as problems unlock), the team roster and the rules.
 */
export function TeamDashboard({ state, phase }: { state: TeamState; phase: string | null }) {
  const { event, team, missions } = state;
  const approved = team.status !== "pending" && team.status !== "disabled";
  const started = phase === "live" || phase === "paused" || phase === "ended";
  const totalPoints = missions.reduce((s, m) => s + m.points, 0);
  const videos = missions.filter((m) => m.capture === "video" || m.capture === "both").length;
  const photos = missions.filter((m) => m.capture === "photo" || m.capture === "both").length;

  return (
    <section className="grid gap-3 sm:gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Your hunt" subtitle={event.name} icon={<CalendarClock className="h-4 w-4" />} />
        {event.description && <p className="-mt-1 mb-3 text-sm text-slate-400">{event.description}</p>}
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
            <dt className="hud-label">Starts</dt>
            <dd className="mt-1 text-slate-100">{fmtDate(event.start_at)}</dd>
          </div>
          <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
            <dt className="hud-label">Ends</dt>
            <dd className="mt-1 text-slate-100">{fmtDate(event.end_at)}</dd>
          </div>
          <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3 sm:col-span-2">
            <dt className="hud-label">Venue</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-slate-100">
              <MapPin className="h-3.5 w-3.5 text-cyan" /> {event.venue}
            </dd>
          </div>
        </dl>
        <ol className="mt-4 space-y-3">
          <Step done label="Team registered" sub={`Team code ${team.join_code} — share it with your teammates`} />
          <Step
            done={approved}
            active={!approved}
            label={approved ? "Approved by the organisers" : "Waiting for organiser approval"}
            sub={approved ? undefined : "This page updates by itself once you're approved."}
          />
          <Step done={started} active={approved && !started} label={started ? "Hunt started" : "Hunt starts"} sub={fmtDate(event.start_at)} />
          <Step done={Boolean(team.finished_at)} active={started && !team.finished_at} label="Solve every problem" sub={`${missions.length} problems · up to ${totalPoints} points`} />
        </ol>
      </Card>

      <Card>
        <CardHeader
          title={`Your problems (${missions.length})`}
          subtitle={missions.length ? "Each one unlocks after the previous one. Details appear when it unlocks." : "The organisers will assign your problems soon."}
          icon={<Target className="h-4 w-4" />}
        />
        {missions.length > 0 && (
          <p className="-mt-1 mb-3 flex flex-wrap gap-3 text-xs text-slate-500">
            {photos > 0 && (
              <span className="flex items-center gap-1">
                <Camera className="h-3.5 w-3.5" /> {photos} need a photo
              </span>
            )}
            {videos > 0 && (
              <span className="flex items-center gap-1">
                <Video className="h-3.5 w-3.5" /> {videos} need a video
              </span>
            )}
          </p>
        )}
        <ol className="space-y-1.5">
          {missions.map((m) => (
            <li
              key={m.number}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-3 py-2",
                m.status === "active" ? "border-cyan/40 bg-cyan/5" : "border-white/5",
              )}
            >
              <span
                className={cn(
                  "grid h-7 w-7 shrink-0 place-items-center rounded-full font-mono text-xs",
                  m.status === "completed" ? "bg-neon text-ink-950" : m.status === "active" ? "border border-cyan text-cyan" : "border border-white/10 text-slate-500",
                )}
              >
                {m.status === "completed" ? <Check className="h-3.5 w-3.5" /> : m.status === "skipped" ? <SkipForward className="h-3.5 w-3.5" /> : m.number}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-sm", m.title ? "text-slate-100" : "text-slate-500")}>
                  {m.title ?? (
                    <span className="inline-flex items-center gap-1">
                      <Lock className="h-3 w-3" /> Problem {m.number} · locked
                    </span>
                  )}
                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                  <span>{m.points} pts</span>
                  {m.capture !== "none" && <span>{m.capture === "both" ? "📸 + 🎥" : m.capture === "video" ? "🎥 video" : "📸 photo"}</span>}
                  {m.time_limit_minutes && (
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" /> {m.time_limit_minutes} min
                    </span>
                  )}
                </span>
              </span>
              <Badge tone={DIFF_TONE[m.difficulty as keyof typeof DIFF_TONE] ?? "slate"}>{m.difficulty}</Badge>
            </li>
          ))}
        </ol>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader title="Team" subtitle={`${team.name} · ${team.team_uid}`} icon={<Users className="h-4 w-4" />} />
        <ul className="flex flex-wrap gap-2 text-sm">
          {team.member_list.map((m, i) => (
            <li key={i} className={cn("rounded-full border px-3 py-1", m.is_leader ? "border-amber/40 text-amber" : "border-white/10 text-slate-300")}>
              {m.name}
              {m.is_leader && " ★"}
            </li>
          ))}
        </ul>
        {team.contact_phone && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
            <Phone className="h-3.5 w-3.5" /> Contact on file: {team.contact_phone}
          </p>
        )}
      </Card>
    </section>
  );
}
