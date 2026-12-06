import { redirect } from "next/navigation";
import { requireTeam } from "@/lib/server/auth";
import { HttpError } from "@/lib/server/http";
import { buildTeamState } from "@/lib/server/team-state";
import { getAdminSupabase, hasServiceRole } from "@/lib/supabase/admin";
import type { TeamState } from "@/lib/types";
import { HuntApp } from "./hunt-app";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hunt" };

/**
 * Builds the team's dashboard data on the server (next to the database) and
 * sends it with the page, so the phone shows the clue immediately instead of
 * loading the page, then waiting for a second round trip.
 */
export default async function HuntPage() {
  if (!hasServiceRole()) redirect("/join");
  let initial: TeamState | null = null;
  try {
    const ctx = await requireTeam({ allowDisabled: true });
    initial = await buildTeamState(ctx);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    if (e.status === 410) redirect("/join?tab=register&expired=1");
    if (e.status === 403) {
      // Signed in but not a team: organisers go to their dashboard.
      const { getSessionUser } = await import("@/lib/server/auth");
      const user = await getSessionUser();
      const { data: admin } = user
        ? await getAdminSupabase().from("admins").select("user_id").eq("user_id", user.id).maybeSingle()
        : { data: null };
      redirect(admin ? "/admin" : "/join");
    }
    redirect("/join");
  }
  return <HuntApp initialState={initial} />;
}
