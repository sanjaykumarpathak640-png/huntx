import { z } from "zod";
import { HttpError, clientIp, json, parseBody, route } from "@/lib/server/http";
import { checkLimit, rateLimit, recordFailure } from "@/lib/server/rate-limit";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { teamEmail } from "@/lib/server/codes";
import { normaliseCode, signInTeam } from "@/lib/server/session";
import { OLD_EVENT_MESSAGE, getSessionUser, isCurrentEventTeam } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

const schema = z.object({ code: z.string().trim().min(4).max(20) });

/**
 * One-step team login: just the 6-character team code.
 * 32^6 ≈ 1 billion possible codes + per-IP rate limiting makes guessing impractical.
 */
export const POST = route(async (req) => {
  const ip = clientIp(req);
  // Flood guard only (hundreds of students can share one campus IP).
  rateLimit(`code:${ip}`, 600, 60_000);
  // Guessing guard: wrong codes per IP. 1 billion possible codes, so even
  // 60 wrong tries per 10 min can't realistically hit a team's code.
  checkLimit(`code-bad:${ip}`, 60, 10 * 60_000);
  const { code: raw } = await parseBody(req, schema);
  const code = normaliseCode(raw);
  if (code.length !== 6) throw new HttpError(400, "Team code has 6 characters.");

  const db = getAdminSupabase();
  const { data: team } = await db.from("teams").select("id,event_id,username,status,name,auth_user_id").eq("join_code", code).maybeSingle();
  if (!team || !team.auth_user_id) {
    recordFailure(`code-bad:${ip}`);
    throw new HttpError(404, "No team found with this code. Check the code and try again.");
  }
  if (!(await isCurrentEventTeam(db, team.event_id))) throw new HttpError(410, OLD_EVENT_MESSAGE, { old_event: true });
  if (team.status === "disabled") throw new HttpError(403, "This team has been disabled by the organisers.");

  // Already signed in as this team on this phone? Skip a new sign-in.
  const current = await getSessionUser().catch(() => null);
  if (current?.id !== team.auth_user_id) await signInTeam(teamEmail(team.username), team.auth_user_id);
  return json({ ok: true, team: team.name, redirect: "/hunt" });
});
