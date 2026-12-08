import "server-only";
import { HttpError } from "./http";
import type { TeamContext } from "./auth";
import { completeActiveClue, syncTeamProgress } from "./progress";
import { eventPhase } from "@/lib/event-time";
import { LIVE_STATUSES, requiredKinds } from "@/lib/media";
import { notify } from "./notify";
import { award } from "./scoring";
import type { ClueRow, MediaKind, ProgressRow, SubmissionRow } from "@/lib/types";

export interface Eligibility {
  clue: ClueRow;
  progress: ProgressRow;
  isActive: boolean;
  isRetake: boolean;
  isLate: boolean;
}

/** Every rule a capture must pass before it is stored (shared by photo and video). */
export async function checkEligibility(ctx: TeamContext, clueId: string, kind: MediaKind): Promise<Eligibility> {
  const { db, team, event, settings } = ctx;
  if (eventPhase(event) !== "live") throw new HttpError(409, "Submissions are closed — the hunt is not live.");
  if (team.status !== "active") throw new HttpError(403, "Your team cannot submit right now.");
  if (team.submissions_locked) throw new HttpError(403, "Submissions are locked for your team. Contact an organiser.");
  if (!/^[0-9a-f-]{36}$/i.test(clueId)) throw new HttpError(400, "Invalid clue.");

  const sync = await syncTeamProgress(db, team, event, settings);
  const clue = sync.clues.find((c) => c.id === clueId);
  if (!clue) throw new HttpError(404, "Clue not available.");
  // One-photo mode: the team sends a photo OR a short video — just one upload.
  if (!settings.one_photo_mode && !requiredKinds(clue).includes(kind)) {
    throw new HttpError(400, kind === "video" ? "This task needs a photo, not a video." : "This task needs a video, not a photo.");
  }
  const progress = sync.progress.find((p) => p.clue_id === clueId);
  if (!progress) throw new HttpError(403, "This clue is still locked.");

  const { data: prevData } = await db
    .from("photo_submissions")
    .select("*")
    .eq("team_id", team.id)
    .eq("clue_id", clueId)
    .eq("media_kind", kind)
    .order("created_at", { ascending: false });
  const latest = ((prevData ?? []) as SubmissionRow[])[0];
  if (settings.one_photo_mode) {
    const { data: existing } = await db
      .from("photo_submissions")
      .select("id,status")
      .eq("team_id", team.id)
      .eq("clue_id", clueId)
      .in("status", LIVE_STATUSES as unknown as string[]);
    if (existing?.length && latest?.status !== "retake_requested") {
      throw new HttpError(409, "Your team has already uploaded — your game is complete.");
    }
  }
  if (latest && (LIVE_STATUSES as readonly string[]).includes(latest.status)) {
    throw new HttpError(409, `A ${kind} for this clue is already submitted.`);
  }
  const isActive = progress.status === "active";
  const isRetake = latest?.status === "retake_requested";
  if (!isActive && !isRetake) throw new HttpError(403, "This clue is closed for submissions.");
  if (settings.gps.require_before_photo && !progress.location_verified_at) {
    throw new HttpError(403, "Verify your location before submitting.");
  }
  let isLate = false;
  if (isActive && progress.deadline_at && Date.now() > Date.parse(progress.deadline_at)) {
    if (!settings.photo.allow_late_submissions) throw new HttpError(403, "The deadline for this clue has passed.");
    isLate = true;
  }
  return { clue, progress, isActive, isRetake, isLate };
}

/** Kinds with a live (pending / approved / flagged) submission for this clue. */
export async function liveKinds(ctx: TeamContext, clueId: string): Promise<Set<MediaKind>> {
  const { data } = await ctx.db
    .from("photo_submissions")
    .select("media_kind,status")
    .eq("team_id", ctx.team.id)
    .eq("clue_id", clueId)
    .in("status", LIVE_STATUSES as unknown as string[]);
  return new Set((data ?? []).map((r) => r.media_kind as MediaKind));
}

/** Late penalty, organiser alert, and unlocking the next clue when every required capture is in. */
export async function afterSubmission(
  ctx: TeamContext,
  e: Eligibility,
  kind: MediaKind,
  sub: { status: string; flags: string[] },
) {
  const { db, team, event, settings } = ctx;
  const { clue, progress, isActive, isRetake, isLate } = e;
  if (isActive) await db.from("team_progress").update({ submitted_at: new Date().toISOString() }).eq("id", progress.id);
  if (isLate) {
    await award(db, {
      team_id: team.id,
      clue_id: clue.id,
      kind: "late",
      points: -settings.scoring.late_penalty,
      reason: `Late submission – Clue ${clue.order_index}`,
    });
  }
  const icon = kind === "video" ? "🎥" : "📸";
  const label = kind === "video" ? "Video" : "Photo";
  await notify(db, {
    event_id: event.id,
    team,
    type: sub.status === "flagged" ? "suspicious_submission" : "photo_submitted",
    severity: sub.status === "flagged" ? "critical" : sub.flags.length ? "warning" : "info",
    clue_number: clue.order_index,
    message:
      sub.status === "flagged"
        ? `🚩 Team ${team.name} – Suspicious ${kind} on Clue ${clue.order_index}: ${sub.flags.join("; ")}`
        : `${icon} Team ${team.name} – ${label} submitted for Clue ${clue.order_index}${isRetake ? " (retake)" : ""}${isLate ? " (late)" : ""}.`,
  });

  // One-photo mode: the upload itself ends the clue (and so the team's game).
  if (isActive && settings.one_photo_mode) {
    await completeActiveClue(db, team, event, settings, progress.id, { clueNumber: clue.order_index });
  } else if (isActive && clue.unlock_rule === "on_submission") {
    const have = await liveKinds(ctx, clue.id);
    if (requiredKinds(clue).every((k) => have.has(k))) {
      await completeActiveClue(db, team, event, settings, progress.id, { clueNumber: clue.order_index });
    }
  }
}

export function timeFlags(capturedAt: number | null, source: "camera" | "gallery"): string[] {
  const now = Date.now();
  const flags: string[] = [];
  if (capturedAt == null) flags.push("No capture timestamp");
  else if (capturedAt > now + 60_000) flags.push("Capture time is in the future (device clock?)");
  else if (now - capturedAt > 15 * 60_000) flags.push("Captured more than 15 minutes before submission");
  if (source === "gallery") flags.push("Uploaded from gallery (not live camera)");
  return flags;
}
