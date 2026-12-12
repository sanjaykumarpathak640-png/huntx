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

const MAX_TEAM_CLUES = 10;
type Db = Awaited<ReturnType<typeof requireAdminEvent>>["db"];

/**
 * A team's OWN clues (one-clue-per-team mode): an ordered list (up to 10,
 * usually 5) written for this team only. The team sees them one at a time;
 * uploading the photo for one opens the next, and the last upload ends its
 * game. Each is a normal clue row assigned to just this team; editing changes
 * it in place. Location fields are filled with the campus centre, never used.
 */
async function load(db: Db, eventId: string, teamId: string) {
  const { data: team } = await db.from("teams").select("*").eq("id", teamId).eq("event_id", eventId).maybeSingle();
  if (!team) throw new HttpError(404, "Team not found.");
  const { data: assigned } = await db.from("team_clues").select("clue_id,position").eq("team_id", team.id).order("position");
  const ids = (assigned ?? []).map((a) => a.clue_id as string);
  if (!ids.length) return { team, clues: [] as OwnClue[] };
  const [{ data: rows }, { data: links }, { data: progress }] = await Promise.all([
    db.from("clues").select("id,title,body,time_limit_minutes,image_path,hint").in("id", ids),
    db.from("team_clues").select("clue_id,team_id").in("clue_id", ids),
    db.from("team_progress").select("clue_id,status,unlocked_at,deadline_at,submitted_at").eq("team_id", team.id).in("clue_id", ids),
  ]);
  const teamsPerClue = new Map<string, number>();
  for (const l of links ?? []) teamsPerClue.set(l.clue_id, (teamsPerClue.get(l.clue_id) ?? 0) + 1);
  const byId = new Map((rows ?? []).map((c) => [c.id as string, c]));
  const progById = new Map((progress ?? []).map((p) => [p.clue_id as string, p]));
  const clues = ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((c) => ({
      ...(c as OwnClueRow),
      shared: (teamsPerClue.get(c!.id) ?? 0) > 1,
      progress: progById.get(c!.id) ?? null,
    })) as OwnClue[];
  return { team, clues };
}

interface OwnClueRow {
  id: string;
  title: string;
  body: string;
  time_limit_minutes: number | null;
  image_path: string | null;
  hint: string | null;
}
type OwnClue = OwnClueRow & {
  shared: boolean;
  progress: { status: string; unlocked_at: string | null; deadline_at: string | null; submitted_at: string | null } | null;
};

export const GET = route<Ctx>(async (_req, { params }) => {
  const { db, event } = await requireAdminEvent("organiser");
  const { clues } = await load(db, event.id, params.id);
  const paths = clues.map((c) => c.image_path).filter((p): p is string => Boolean(p));
  const urls = paths.length ? await signedUrls(db, "clue-media", paths) : new Map<string, string | null>();
  return json({ clues: clues.map((c) => ({ ...c, image_url: c.image_path ? urls.get(c.image_path) ?? null : null })) });
});

const clueInput = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().max(120).optional().default(""),
  body: z.string().trim().min(1, "Write the clue").max(4000),
  hint: z.string().trim().max(1000).optional().default(""),
  time_limit_minutes: z.number().int().min(1).max(24 * 60).nullable().optional().default(null),
});
const schema = z.object({ clues: z.array(clueInput).min(1, "Add at least one clue").max(MAX_TEAM_CLUES) });

export const PUT = route<Ctx>(async (req, { params }) => {
  const { db, event, settings } = await requireAdminEvent("organiser");
  const body = await parseBody(req, schema);
  const { team, clues: current } = await load(db, event.id, params.id);
  const mine = new Map(current.filter((c) => !c.shared).map((c) => [c.id, c]));

  const { data: last } = await db.from("clues").select("order_index").eq("event_id", event.id).order("order_index", { ascending: false }).limit(1).maybeSingle();
  let nextIndex = (last?.order_index ?? 0) + 1;
  const ids: string[] = [];

  for (let i = 0; i < body.clues.length; i++) {
    const c = body.clues[i];
    const fields = {
      title: c.title || `${team.name} · clue ${i + 1}`,
      body: c.body,
      hint: c.hint || null,
      time_limit_minutes: c.time_limit_minutes ?? null,
    };
    const existing = c.id ? mine.get(c.id) : undefined;
    if (existing) {
      const { error } = await db.from("clues").update({ ...fields, is_active: true }).eq("id", existing.id);
      if (error) throw new HttpError(500, "Could not save the clues.");
      // A new timer applies to a clue that's already running too.
      const p = existing.progress;
      if (p?.status === "active" && !p.submitted_at && existing.time_limit_minutes !== fields.time_limit_minutes) {
        const end = Date.parse(event.end_at);
        const deadline = fields.time_limit_minutes ? Math.min(Date.now() + fields.time_limit_minutes * 60_000, end) : end;
        await db.from("team_progress").update({ deadline_at: new Date(deadline).toISOString() }).eq("team_id", team.id).eq("clue_id", existing.id).eq("status", "active");
      }
      ids.push(existing.id);
    } else {
      const { data: created, error } = await db
        .from("clues")
        .insert({
          ...fields,
          event_id: event.id,
          order_index: nextIndex++,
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
      if (error || !created) throw new HttpError(500, "Could not create the clues.");
      ids.push(created.id);
    }
  }

  await replaceTeamClues(db, event.id, team.id, ids);

  // This team's own clues that were removed from the list: hide them.
  const dropped = [...mine.keys()].filter((id) => !ids.includes(id));
  if (dropped.length) await db.from("clues").update({ is_active: false }).in("id", dropped);

  // An approved team gets its first (or next) clue at once — its timer starts now.
  if (team.status === "active") {
    clearCaches(); // the new/edited clues must be visible to the unlock below
    await syncTeamProgress(db, team as TeamRow, event, settings).catch((e) => console.error("[own-clues] unlock", e));
  }
  await notify(db, {
    event_id: event.id,
    team,
    type: "clues_assigned",
    severity: "info",
    message: `🧩 Team ${team.name} – ${ids.length} clue${ids.length > 1 ? "s" : ""} ${current.length ? "updated" : "set"}.`,
  });
  return json({ ok: true, clue_ids: ids });
});
