import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./http";

/**
 * Replaces a team's clue set with `clueIds` (in that order). Ids that are not
 * clues of this event are refused. If the team's current active clue is not in
 * the new set it is marked skipped, so the next assigned clue unlocks.
 * Returns the number of clues assigned (0 = team plays all event clues).
 */
export async function replaceTeamClues(db: SupabaseClient, eventId: string, teamId: string, clueIds: string[]) {
  const ids = [...new Set(clueIds)];
  if (ids.length) {
    const { data: valid } = await db.from("clues").select("id").eq("event_id", eventId).in("id", ids);
    if ((valid ?? []).length !== ids.length) throw new HttpError(400, "Some clues do not belong to this event.");
  }
  await db.from("team_clues").delete().eq("team_id", teamId);
  if (ids.length) {
    const { error } = await db.from("team_clues").insert(ids.map((clue_id, i) => ({ team_id: teamId, clue_id, position: i + 1 })));
    if (error) throw new HttpError(500, "Could not save the clue set.");
    const { data: active } = await db.from("team_progress").select("id,clue_id").eq("team_id", teamId).eq("status", "active").maybeSingle();
    if (active && !ids.includes(active.clue_id)) {
      await db.from("team_progress").update({ status: "skipped", completed_at: new Date().toISOString() }).eq("id", active.id);
    }
  }
  return ids.length;
}
