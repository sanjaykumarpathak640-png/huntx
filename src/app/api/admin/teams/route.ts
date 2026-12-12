import { teamPassword } from "@/lib/server/session";
import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdminEvent } from "@/lib/server/admin-helpers";
import { computeLeaderboard } from "@/lib/server/leaderboard";
import { availableUsername, slugUsername, teamEmail, uniqueTeamCodes } from "@/lib/server/codes";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const { db, event, settings } = await requireAdminEvent();
  const [{ data: teams }, { data: members }, { data: active }, board, { data: live }, { data: sets }] = await Promise.all([
    db.from("teams").select("*").eq("event_id", event.id).order("created_at"),
    db.from("team_members").select("team_id,name,email,phone,is_leader,teams!inner(event_id)").eq("teams.event_id", event.id),
    db
      .from("team_progress")
      .select("team_id,location_verified_at,clues(order_index,title),teams!inner(event_id)")
      .eq("teams.event_id", event.id)
      .eq("status", "active"),
    computeLeaderboard(db, event, settings, { fresh: true }),
    db.from("team_live_locations").select("team_id,updated_at").eq("event_id", event.id),
    db.from("team_clues").select("team_id,teams!inner(event_id)").eq("teams.event_id", event.id),
  ]);
  // Own-clues mode: total time per team, first clue appeared → last upload.
  const { data: timing } = settings.one_photo_mode
    ? await db
        .from("team_progress")
        .select("team_id,unlocked_at,submitted_at,status,teams!inner(event_id)")
        .eq("teams.event_id", event.id)
        .neq("status", "locked")
    : { data: [] as { team_id: string; unlocked_at: string; submitted_at: string | null; status: string }[] };
  const span = new Map<string, { start: number; end: number; open: boolean }>();
  for (const p of timing ?? []) {
    const cur = span.get(p.team_id) ?? { start: Infinity, end: 0, open: false };
    cur.start = Math.min(cur.start, Date.parse(p.unlocked_at as string));
    if (p.submitted_at) cur.end = Math.max(cur.end, Date.parse(p.submitted_at as string));
    if (p.status === "active" && !p.submitted_at) cur.open = true;
    span.set(p.team_id, cur);
  }
  const tookMs = new Map<string, number>();
  span.forEach((v, k) => {
    if (!v.open && v.end > 0 && v.end >= v.start) tookMs.set(k, v.end - v.start);
  });
  const clueCount = new Map<string, number>();
  for (const r of sets ?? []) clueCount.set(r.team_id, (clueCount.get(r.team_id) ?? 0) + 1);
  const liveAt = new Map((live ?? []).map((l) => [l.team_id, l.updated_at as string]));
  const byTeam = new Map(board.map((r) => [r.team_id, r]));
  const rows = (teams ?? []).map((t) => {
    const lb = byTeam.get(t.id);
    const cur = (active ?? []).find((a) => a.team_id === t.id) as
      | { location_verified_at: string | null; clues: { order_index: number; title: string } | null }
      | undefined;
    const la = liveAt.get(t.id);
    return {
      ...t,
      clue_count: clueCount.get(t.id) ?? 0,
      time_taken_ms: t.status === "finished" ? tookMs.get(t.id) ?? null : null,
      last_location_at: la && (!t.last_location_at || Date.parse(la) > Date.parse(t.last_location_at)) ? la : t.last_location_at,
      members: (members ?? []).filter((m) => m.team_id === t.id).map(({ teams: _t, team_id: _i, ...m }) => m),
      score: lb?.score ?? 0,
      rank: lb?.rank ?? null,
      completed: lb?.completed ?? 0,
      current_clue: cur?.clues ? { number: cur.clues.order_index, title: cur.clues.title, verified: Boolean(cur.location_verified_at) } : null,
    };
  });
  return json({ teams: rows });
});

const createSchema = z.object({
  name: z.string().trim().min(2).max(48),
  leader_name: z.string().trim().min(2).max(80),
  members: z.array(z.string().trim().min(1).max(80)).max(8).default([]),
  contact_email: z.string().email().optional().or(z.literal("")),
  contact_phone: z.string().trim().max(20).optional().or(z.literal("")),
});

/** Admin-created team accounts. Teams log in with the returned 6-character code. */
export const POST = route(async (req) => {
  const { db, event, user } = await requireAdminEvent("organiser");
  const body = await parseBody(req, createSchema);

  const { data: dupName } = await db.from("teams").select("id").eq("event_id", event.id).ilike("name", body.name.replace(/[\\%_]/g, "\\$&")).limit(1);
  if (dupName?.length) throw new HttpError(409, "Team name already exists.");

  const username = await availableUsername(db, slugUsername(body.name));
  const password = teamPassword(teamEmail(username)); // internal only; teams log in with their code

  const { data: created, error: authErr } = await db.auth.admin.createUser({
    email: teamEmail(username),
    password,
    email_confirm: true,
    user_metadata: { team_name: body.name, kind: "team", created_by: user.id },
  });
  if (authErr || !created.user) throw new HttpError(409, authErr?.message ?? "Could not create auth user.");

  const codes = await uniqueTeamCodes(db);
  const { data: team, error } = await db
    .from("teams")
    .insert({
      event_id: event.id,
      auth_user_id: created.user.id,
      name: body.name,
      username,
      leader_name: body.leader_name,
      contact_email: body.contact_email || null,
      contact_phone: body.contact_phone || null,
      created_by_admin: true,
      ...codes,
    })
    .select("*")
    .single();
  if (error || !team) {
    await db.auth.admin.deleteUser(created.user.id);
    throw new HttpError(500, "Could not create team.");
  }
  await db.from("team_members").insert([
    { team_id: team.id, name: body.leader_name, is_leader: true, phone: body.contact_phone || null },
    ...(body.members ?? []).filter((m) => m !== body.leader_name).map((name) => ({ team_id: team.id, name })),
  ]);
  await db.from("profiles").upsert({ id: created.user.id, team_id: team.id, role: "participant" });

  return json({ team, credentials: { join_code: team.join_code, name: team.name } }, 201);
});
