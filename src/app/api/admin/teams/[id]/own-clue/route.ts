import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdminEvent } from "@/lib/server/admin-helpers";
import { syncTeamProgress } from "@/lib/server/progress";
import { clearCaches } from "@/lib/server/cache";
import type { TeamRow } from "@/lib/types";
import { replaceTeamClues } from "@/lib/server/team-clues";
import { signedUrls } from "@/lib/server/signed-urls";
import { notify } from "@/lib/server/notify";
import { IIT_PATNA } from "@/lib/geo";

export const dynamic = "force-dynamic";
type Ctx = { params: { id: string } };

/**
 * A team's OWN clue (one-photo mode): one clue written for this team only.
 * It is a normal clue row assigned to just this team; editing changes it in
 * place. Location fields are filled with the campus centre and never used.
 */
async function load(db: Awaited<ReturnType<typeof requireAdminEvent>>["db"], eventId: string, teamId: string) {
  const { data: team } = await db.from("teams").select("*").eq("id", teamId).eq("event_id", eventId).maybeSingle();
  if (!team) throw new HttpError(404, "Team not found.");
  const { data: assigned } = await db.from("team_clues").select("clue_id").eq("team_id", team.id).order("position");
  let clue = null;
  let shared = false;
  if (assigned?.length === 1) {
    const [{ data: c }, { count }] = await Promise.all([
      db.from("clues").select("id,title,body,time_limit_minutes,image_path,hint").eq("id", assigned[0].clue_id).maybeSingle(),
      db.from("team_clues").select("team_id", { count: "exact", head: true }).eq("clue_id", assigned[0].clue_id),
    ]);
    clue = c;
    shared = (count ?? 0) > 1;
  }
  const { data: progress } = clue
    ? await db.from("team_progress").select("status,deadline_at,submitted_at").eq("team_id", team.id).eq("clue_id", clue.id).maybeSingle()
    : { data: null };
  return { team, clue, shared, progress, otherClues: (assigned?.length ?? 0) > 1 };
}

export const GET = route<Ctx>(async (_req, { params }) => {
  const { db, event } = await requireAdminEvent("organiser");
  const r = await load(db, event.id, params.id);
  const image_url = r.clue?.image_path ? (await signedUrls(db, "clue-media", [r.clue.image_path])).get(r.clue.image_path) ?? null : null;
  return json({ clue: r.clue ? { ...r.clue, image_url } : null, shared: r.shared, progress: r.progress, other_clues: r.otherClues });
});

const schema = z.object({
  title: z.string().trim().max(120).optional().default(""),
  body: z.string().trim().min(1, "Write the clue").max(4000),
  hint: z.string().trim().max(1000).optional().default(""),
  time_limit_minutes: z.number().int().min(1).max(24 * 60).nullable().optional().default(null),
});

export const PUT = route<Ctx>(async (req, { params }) => {
  const { db, event, settings } = await requireAdminEvent("organiser");
  const body = await parseBody(req, schema);
  const r = await load(db, event.id, params.id);
  const fields = {
    title: body.title || `${r.team.name}'s clue`,
    body: body.body,
    hint: body.hint || null,
    time_limit_minutes: body.time_limit_minutes ?? null,
  };

  let clueId: string;
  if (r.clue && !r.shared) {
    const { error } = await db.from("clues").update(fields).eq("id", r.clue.id);
    if (error) throw new HttpError(500, "Could not save the clue.");
    clueId = r.clue.id;
    // A new timer applies to a clue that's already running too.
    if (r.progress?.status === "active" && !r.progress.submitted_at) {
      const deadline = fields.time_limit_minutes ? new Date(Date.now() + fields.time_limit_minutes * 60_000) : null;
      const end = Date.parse(event.end_at);
      const at = deadline ? new Date(Math.min(deadline.getTime(), end)).toISOString() : new Date(end).toISOString();
      await db.from("team_progress").update({ deadline_at: at }).eq("team_id", r.team.id).eq("clue_id", clueId).eq("status", "active");
    }
  } else {
    const { data: last } = await db.from("clues").select("order_index").eq("event_id", event.id).order("order_index", { ascending: false }).limit(1).maybeSingle();
    const { data: created, error } = await db
      .from("clues")
      .insert({
        ...fields,
        event_id: event.id,
        order_index: (last?.order_index ?? 0) + 1,
        target_lat: IIT_PATNA.lat,
        target_lng: IIT_PATNA.lng,
        radius_m: 2000,
        points: 100,
        photo_required: true,
        capture_mode: "photo",
        unlock_rule: "on_submission",
        is_active: true,
        language: "en",
        difficulty: "medium",
      })
      .select("id")
      .single();
    if (error || !created) throw new HttpError(500, "Could not create the clue.");
    clueId = created.id;
    await replaceTeamClues(db, event.id, r.team.id, [clueId]);
  }
  // An approved team gets the new clue at once (its timer starts now).
  if (r.team.status === "active") {
    clearCaches(); // the new/edited clue must be visible to the unlock below
    await syncTeamProgress(db, r.team as TeamRow, event, settings).catch((e) => console.error("[own-clue] unlock", e));
  }
  await notify(db, {
    event_id: event.id,
    team: r.team,
    type: "clues_assigned",
    severity: "info",
    message: `🧩 Team ${r.team.name} – clue ${r.clue && !r.shared ? "updated" : "set"}.`,
  });
  return json({ ok: true, clue_id: clueId });
});
