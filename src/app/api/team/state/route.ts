import { json, route } from "@/lib/server/http";
import { requireTeam } from "@/lib/server/auth";
import { buildTeamState } from "@/lib/server/team-state";

export const dynamic = "force-dynamic";

/** See buildTeamState: the only clue data a participant ever receives. */
export const GET = route(async () => {
  const ctx = await requireTeam({ allowDisabled: true });
  return json(await buildTeamState(ctx));
});
