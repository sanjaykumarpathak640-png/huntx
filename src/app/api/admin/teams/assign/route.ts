import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdminEvent } from "@/lib/server/admin-helpers";
import { notify } from "@/lib/server/notify";
import { replaceTeamClues } from "@/lib/server/team-clues";

export const dynamic = "force-dynamic";

const schema = z.object({
  mode: z.enum(["rotate", "shuffle", "clear"]),
  count: z.number().int().min(1).max(500).nullable().optional(), // clues per team (default: all)
  include_pending: z.boolean().default(true),
});

function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/**
 * Gives every team its own clue set in one go.
 *  rotate  – same clues, but each team starts at a different clue (teams spread over campus)
 *  shuffle – random order (and a random subset if `count` is set) for each team
 *  clear   – every team plays all event clues in event order
 */
export const POST = route(async (req) => {
  const { db, event } = await requireAdminEvent("organiser");
  const body = await parseBody(req, schema);
  const statuses = ["active", ...(body.include_pending ? ["pending"] : [])];
  const [{ data: teams }, { data: clues }] = await Promise.all([
    db.from("teams").select("id,name").eq("event_id", event.id).in("status", statuses).order("created_at"),
    db.from("clues").select("id").eq("event_id", event.id).eq("is_active", true).order("order_index"),
  ]);
  const ids = (clues ?? []).map((c) => c.id);
  if (!teams?.length) throw new HttpError(409, "No teams to assign.");
  if (body.mode !== "clear" && !ids.length) throw new HttpError(409, "Create some active clues first.");
  const take = Math.min(body.count ?? ids.length, ids.length);

  for (let i = 0; i < teams.length; i++) {
    let set: string[] = [];
    if (body.mode === "rotate") {
      const k = i % ids.length;
      set = [...ids.slice(k), ...ids.slice(0, k)].slice(0, take);
    } else if (body.mode === "shuffle") {
      set = shuffle(ids).slice(0, take);
    }
    await replaceTeamClues(db, event.id, teams[i].id, set);
  }
  await notify(db, {
    event_id: event.id,
    type: "clues_assigned",
    severity: "info",
    message:
      body.mode === "clear"
        ? `🧩 All ${teams.length} teams now play every event clue.`
        : `🧩 Assigned ${take} clues to each of ${teams.length} teams (${body.mode === "rotate" ? "different starting clue" : "random order"}).`,
  });
  return json({ ok: true, teams: teams.length, per_team: body.mode === "clear" ? 0 : take });
});
