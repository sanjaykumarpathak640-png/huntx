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
  const urlFor = paths.length ? await signedUrls(db, "submissions", [...paths, ...thumbs]) : new Map<string, string | null>();
  return json({
    submissions: rows.map((r) => ({
      ...r,
      url: urlFor.get(r.storage_path) ?? null,
      thumb_url: urlFor.get(thumbPath(r.storage_path)) ?? null,
    })),
  });
});
