import { json, route } from "@/lib/server/http";
import { requireAdminEvent } from "@/lib/server/admin-helpers";
import { signedUrls, thumbPath } from "@/lib/server/signed-urls";

export const dynamic = "force-dynamic";

/** Lists submissions with short-lived signed URLs (bucket is private). */
export const GET = route(async (req) => {
  const { db, event } = await requireAdminEvent();
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const teamId = url.searchParams.get("team");
  let q = db
    .from("photo_submissions")
    .select("*,teams!inner(id,name,team_uid,event_id),clues(order_index,title,photo_required,capture_mode,points,radius_m)")
    .eq("teams.event_id", event.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (status && ["pending", "approved", "rejected", "flagged", "retake_requested"].includes(status)) q = q.eq("status", status);
  if (teamId && /^[0-9a-f-]{36}$/i.test(teamId)) q = q.eq("team_id", teamId);
  const { data } = await q;
  const rows = data ?? [];
  const paths = rows.map((r) => r.storage_path as string);
  const thumbs = rows.filter((r) => (r.media_kind ?? "photo") === "photo").map((r) => thumbPath(r.storage_path));
  const teamIds = [...new Set(rows.map((r) => r.team_id as string))];
  const [urlFor, { data: prog }] = await Promise.all([
    paths.length ? signedUrls(db, "submissions", [...paths, ...thumbs]) : Promise.resolve(new Map<string, string | null>()),
    teamIds.length
      ? db.from("team_progress").select("team_id,clue_id,unlocked_at").in("team_id", teamIds)
      : Promise.resolve({ data: [] as { team_id: string; clue_id: string; unlocked_at: string }[] }),
  ]);
  // When the clue appeared for the team → how long they took to upload this.
  const startedAt = new Map((prog ?? []).map((p) => [`${p.team_id}|${p.clue_id}`, p.unlocked_at as string]));
  return json({
    submissions: rows.map((r) => {
      const started = startedAt.get(`${r.team_id}|${r.clue_id}`) ?? null;
      return {
        ...r,
        url: urlFor.get(r.storage_path) ?? null,
        thumb_url: urlFor.get(thumbPath(r.storage_path)) ?? null,
        started_at: started,
        time_taken_ms: started ? Math.max(0, Date.parse(r.created_at) - Date.parse(started)) : null,
      };
    }),
  });
});
