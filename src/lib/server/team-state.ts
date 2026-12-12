import "server-only";
import { signedUrls } from "@/lib/server/signed-urls";
import type { TeamContext } from "@/lib/server/auth";
import { syncTeamProgress } from "@/lib/server/progress";
import { computeLeaderboard } from "@/lib/server/leaderboard";
import { eventPhase, remainingMs } from "@/lib/event-time";
import { fuzzedZone } from "@/lib/geo";
import { LIVE_STATUSES, requiredKinds } from "@/lib/media";
import type { MediaKind, SubmissionRow, TeamState } from "@/lib/types";


/**
 * The participant's single source of truth. Returns ONLY:
 *  - the currently unlocked clue (no coordinates, no future clues),
 *  - the hint text only if the team already paid for it,
 *  - an approximate zone (never the exact target) if the organiser enabled reveal_zone.
 *  - with clue protection on, NOT even the clue text/image: those come only
 *    from /api/team/reveal, which counts every view.
 */
/**
 * State to send back right after a team action (verify, submit…), so the
 * phone updates without a second request. Re-reads the team row and ranks.
 * Never throws: on any problem the phone just reloads the state itself.
 */
export async function stateAfterAction(ctx: TeamContext): Promise<TeamState | undefined> {
  try {
    const { data: team } = await ctx.db.from("teams").select("*").eq("id", ctx.team.id).single();
    // Ranks matter after an action only when teams compete on points; in
    // own-clues mode the leaderboard isn't shown, so skip recomputing it.
    return await buildTeamState({ ...ctx, team: (team ?? ctx.team) as TeamContext["team"] }, { fresh: !ctx.settings.one_photo_mode });
  } catch (e) {
    console.error("[stateAfterAction]", e);
    return undefined;
  }
}

export async function buildTeamState(ctx: TeamContext, opts: { fresh?: boolean } = {}): Promise<TeamState> {
  const { db, event, settings } = ctx;
  const sync = await syncTeamProgress(db, ctx.team, event, settings);
  const team = sync.team;
  const now = Date.now();

  const [membersRes, subsRes, annRes, board] = await Promise.all([
    db.from("team_members").select("name,is_leader").eq("team_id", team.id).order("is_leader", { ascending: false }),
    db.from("photo_submissions").select("*").eq("team_id", team.id).order("created_at", { ascending: false }).limit(50),
    db.from("announcements").select("id,message,severity,created_at").eq("event_id", event.id).order("created_at", { ascending: false }).limit(5),
    computeLeaderboard(db, event, settings, { fresh: opts.fresh }),
  ]);
  const subs = (subsRes.data ?? []) as SubmissionRow[];
  const me = board.find((r) => r.team_id === team.id);

  const progressByClue = new Map(sync.progress.map((p) => [p.clue_id, p]));
  const track = sync.clues.map((c) => {
    const p = progressByClue.get(c.id);
    return {
      number: c.order_index,
      status: (p ? p.status : "locked") as "completed" | "skipped" | "active" | "locked",
    };
  });

  let current: TeamState["current"] = null;
  if (sync.active && team.status !== "disqualified") {
    const clue = sync.clues.find((c) => c.id === sync.active!.clue_id);
    if (clue) {
      const p = sync.active;
      const latestOf = (k: MediaKind) => subs.find((s) => s.clue_id === clue.id && (s.media_kind ?? "photo") === k) ?? null;
      const media = { photo: latestOf("photo"), video: latestOf("video") };
      const latest = subs.find((s) => s.clue_id === clue.id) ?? null;
      const verified = Boolean(p.location_verified_at);
      const maxAttempts = clue.max_gps_attempts ?? settings.gps.max_attempts_per_clue;
      const kinds = requiredKinds(clue);
      const isLive = (x: SubmissionRow | null) => Boolean(x && (LIVE_STATUSES as readonly string[]).includes(x.status));
      let awaiting: NonNullable<TeamState["current"]>["awaiting"] = null;
      if (!verified && (settings.gps.require_before_photo || kinds.length === 0)) awaiting = "verification";
      else if (kinds.some((k) => !isLive(media[k]))) awaiting = "photo";
      else if (clue.unlock_rule === "on_approval") awaiting = "approval";
      else if (clue.unlock_rule === "manual") awaiting = "organiser";
      const prot = settings.protection;
      const protectedView = prot.enabled;
      let imageUrl: string | null = null;
      if (clue.image_path && !protectedView) {
        // same URL across polls, so the phone keeps the image cached
        imageUrl = (await signedUrls(db, "clue-media", [clue.image_path])).get(clue.image_path) ?? null;
      }
      const brief = (x: SubmissionRow | null) => (x ? { id: x.id, status: x.status, comment: x.admin_comment, created_at: x.created_at } : null);
      current = {
        clue: {
          id: clue.id,
          number: clue.order_index,
          title: clue.title,
          body: protectedView ? "" : clue.body,
          body_alt: protectedView ? null : clue.body_alt,
          language: clue.language,
          difficulty: clue.difficulty,
          points: clue.points,
          photo_required: clue.photo_required,
          capture_mode: clue.capture_mode ?? "photo",
          unlock_rule: clue.unlock_rule,
          has_hint: Boolean(clue.hint),
          hint: p.hint_used ? clue.hint : null,
          hint_penalty: clue.hint_penalty,
          radius_m: clue.radius_m,
          image_url: imageUrl,
          protected: protectedView,
        },
        protection: protectedView
          ? { reveals_used: p.reveal_count ?? 0, max_reveals: prot.max_reveals, burned: Boolean(p.burned_at), burned_reason: p.burned_reason ?? null }
          : null,
        media: { photo: brief(media.photo), video: brief(media.video) },
        unlocked_at: p.unlocked_at,
        deadline_at: p.deadline_at,
        location_verified: verified,
        gps_attempts: p.gps_attempts,
        gps_max_attempts: maxAttempts,
        zone: verified
          ? { lat: clue.target_lat, lng: clue.target_lng, radius_m: clue.radius_m, exact: true }
          : clue.reveal_zone
            ? { ...fuzzedZone(clue.id, clue.target_lat, clue.target_lng, clue.radius_m), exact: false }
            : null,
        submission: brief(latest),
        awaiting,
      };
    }
  }

  // Retakes requested on already-completed clues
  const clueById = new Map(sync.clues.map((c) => [c.id, c]));
  const latestPerClue = new Map<string, SubmissionRow>();
  for (const s of subs) {
    const key = `${s.clue_id}:${s.media_kind ?? "photo"}`;
    if (!latestPerClue.has(key)) latestPerClue.set(key, s);
  }
  const retakes = [...latestPerClue.values()]
    .filter((s) => s.status === "retake_requested" && s.clue_id !== current?.clue.id && clueById.has(s.clue_id))
    .map((s) => ({
      clue_id: s.clue_id,
      number: clueById.get(s.clue_id)!.order_index,
      title: clueById.get(s.clue_id)!.title,
      comment: s.admin_comment,
      media_kind: (s.media_kind ?? "photo") as MediaKind,
    }));

  const state: TeamState = {
    serverNow: now,
    event: {
      id: event.id,
      name: event.name,
      venue: event.venue,
      phase: eventPhase(event, now),
      start_at: event.start_at,
      end_at: event.end_at,
      remaining_ms: remainingMs(event, now),
      rules: event.rules ?? [],
      description: event.description ?? null,
    },
    team: {
      id: team.id,
      name: team.name,
      team_uid: team.team_uid,
      join_code: team.join_code,
      leader_name: team.leader_name,
      status: team.status,
      warning_count: team.warning_count,
      flagged: team.flagged,
      submissions_locked: team.submissions_locked,
      location_sharing: team.location_sharing,
      members: (membersRes.data ?? []).map((m) => m.name),
      member_list: (membersRes.data ?? []).map((m) => ({ name: m.name, is_leader: Boolean(m.is_leader) })),
      contact_phone: team.contact_phone ?? null,
      started_at: team.started_at,
      finished_at: team.finished_at,
    },
    config: {
      warning_threshold: settings.anticheat.warning_threshold,
      anticheat_enabled: settings.anticheat.enabled,
      fullscreen_mode: settings.anticheat.fullscreen_mode,
      allow_gallery_upload: settings.photo.allow_gallery_upload,
      require_gps_before_photo: settings.gps.require_before_photo,
      periodic_updates: settings.gps.periodic_updates,
      periodic_interval_seconds: settings.gps.periodic_interval_seconds,
      max_accuracy_m: settings.gps.max_accuracy_m,
      max_size_mb: settings.photo.max_size_mb,
      max_video_seconds: settings.photo.max_video_seconds,
      max_video_mb: settings.photo.max_video_mb,
      live_tracking: settings.gps.live_tracking,
      live_interval_seconds: settings.gps.live_interval_seconds,
      one_photo_mode: settings.one_photo_mode,
      protection: {
        enabled: settings.protection.enabled,
        reveal_seconds: settings.protection.reveal_seconds,
        max_reveals: settings.protection.max_reveals,
        burn_on_leave: settings.protection.burn_on_leave,
      },
    },
    stats: {
      rank: me?.rank ?? null,
      score: me?.score ?? 0,
      total_clues: sync.clues.length,
      completed: sync.progress.filter((p) => p.status === "completed").length,
      teams: board.length,
    },
    track,
    missions: sync.clues.map((c) => {
      const st = (progressByClue.get(c.id)?.status ?? "locked") as "completed" | "skipped" | "active" | "locked";
      return {
        number: c.order_index,
        status: st,
        title: st === "locked" ? null : c.title,
        difficulty: c.difficulty,
        points: c.points,
        capture: (c.photo_required ? c.capture_mode ?? "photo" : "none") as "photo" | "video" | "both" | "none",
        time_limit_minutes: c.time_limit_minutes,
      };
    }),
    current,
    retakes,
    history: subs.slice(0, 20).map((s) => ({
      clue_number: clueById.get(s.clue_id)?.order_index ?? 0,
      title: clueById.get(s.clue_id)?.title ?? "Clue",
      status: s.status,
      created_at: s.created_at,
      is_late: s.is_late,
      media_kind: (s.media_kind ?? "photo") as MediaKind,
    })),
    announcements: annRes.data ?? [],
    finished: sync.finished,
    waiting_for_clue: settings.one_photo_mode && !sync.finished && sync.clues.length === 0,
    timing: settings.one_photo_mode ? ownClueTiming(sync.clues, sync.progress) : undefined,
  };
  return state;
}

/**
 * Own-clues mode timing: total time from the moment the team's FIRST clue
 * appeared; it stops at the upload for the LAST clue (null until then).
 */
function ownClueTiming(clues: { id: string }[], progress: { clue_id: string; unlocked_at: string; submitted_at: string | null; status: string }[]) {
  const mine = progress.filter((p) => clues.some((c) => c.id === p.clue_id) && p.status !== "locked");
  if (!mine.length) return { started_at: null, submitted_at: null };
  const started = mine.reduce((a, p) => (Date.parse(p.unlocked_at) < Date.parse(a) ? p.unlocked_at : a), mine[0].unlocked_at);
  const allDone = clues.length > 0 && clues.every((c) => mine.some((p) => p.clue_id === c.id && p.submitted_at));
  const lastUpload = allDone ? mine.map((p) => p.submitted_at!).sort().at(-1)! : null;
  return { started_at: started, submitted_at: lastUpload };
}
