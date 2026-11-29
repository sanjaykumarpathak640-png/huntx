import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdminEvent } from "@/lib/server/admin-helpers";
import { notify } from "@/lib/server/notify";
import { replaceTeamClues } from "@/lib/server/team-clues";

export const dynamic = "force-dynamic";
type Ctx = { params: { id: string } };

/** The team's clue set: every event clue, plus the ids assigned to this team in order (empty = all clues). */
export const GET = route<Ctx>(async (_req, { params }) => {
  const { db, event } = await requireAdminEvent("organiser");
  const { data: team } = await db.from("teams").select("id").eq("id", params.id).eq("event_id", event.id).maybeSingle();
  if (!team) throw new HttpError(404, "Team not found.");
  const [{ data: clues }, { data: assigned }, { data: progress }] = await Promise.all([
    db.from("clues").select("id,order_index,title,difficulty,is_active,capture_mode").eq("event_id", event.id).order("order_index"),
    db.from("team_clues").select("clue_id,position").eq("team_id", team.id).order("position"),
    db.from("team_progress").select("clue_id,status").eq("team_id", team.id),
  ]);
  return json({ clues: clues ?? [], assigned: (assigned ?? []).map((a) => a.clue_id), progress: progress ?? [] });
});

const schema = z.object({ clue_ids: z.array(z.string().uuid()).max(500) });

/** Replace the team's clue set. An empty list means "play all event clues". */
export const PUT = route<Ctx>(async (req, { params }) => {
  const { db, event } = await requireAdminEvent("organiser");
  const { clue_ids } = await parseBody(req, schema);
  const { data: team } = await db.from("teams").select("id,name").eq("id", params.id).eq("event_id", event.id).maybeSingle();
  if (!team) throw new HttpError(404, "Team not found.");
  const n = await replaceTeamClues(db, event.id, team.id, clue_ids);
  await notify(db, {
    event_id: event.id,
    team,
    type: "clues_assigned",
    severity: "info",
    message: n ? `🧩 Team ${team.name} – ${n} clues assigned.` : `🧩 Team ${team.name} – now plays all event clues.`,
  });
  return json({ ok: true, count: n });
});
