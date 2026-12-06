import { json, route } from "@/lib/server/http";
import { requireAdminEvent } from "@/lib/server/admin-helpers";
import { computeLeaderboard } from "@/lib/server/leaderboard";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const { db, event, settings } = await requireAdminEvent();
  const trailTeam = new URL(req.url).searchParams.get("trail");
  if (trailTeam) {
    if (!/^[0-9a-f-]{36}$/i.test(trailTeam)) return json({ trail: [] });
    const { data: t } = await db.from("teams").select("id").eq("id", trailTeam).eq("event_id", event.id).maybeSingle();
    if (!t) return json({ trail: [] });
    const { data } = await db
      .from("location_pings")
      .select("lat,lng,created_at")
      .eq("team_id", t.id)
      .order("created_at", { ascending: false })
      .limit(240);
    return json({ trail: (data ?? []).reverse() });
  }
  const [{ data: teams }, { data: clues }, { data: verifs }, { data: subs }, { data: active }, board, { data: live }] = await Promise.all([
    db.from("teams").select("*").eq("event_id", event.id),
    db.from("clues").select("id,order_index,title,target_lat,target_lng,radius_m,is_active").eq("event_id", event.id).order("order_index"),
    db
      .from("location_verifications")
      .select("id,team_id,lat,lng,accuracy,verified,suspicious,created_at,clues(order_index),teams!inner(event_id,name)")
      .eq("teams.event_id", event.id)
      .eq("verified", true)
      .order("created_at", { ascending: false })
      .limit(500),
    db
      .from("photo_submissions")
      .select("id,team_id,lat,lng,status,created_at,clues(order_index),teams!inner(event_id,name)")
      .eq("teams.event_id", event.id)
      .not("lat", "is", null)
      .limit(500),
    db
      .from("team_progress")
      .select("team_id,location_verified_at,clues(order_index,title),teams!inner(event_id)")
      .eq("teams.event_id", event.id)
      .eq("status", "active"),
    computeLeaderboard(db, event, settings, { fresh: true }),
    db.from("team_live_locations").select("*").eq("event_id", event.id),
  ]);
  const lb = new Map(board.map((r) => [r.team_id, r]));
  const liveBy = new Map((live ?? []).map((l) => [l.team_id, l]));
  const show = settings.gps.share_last_location;
  return json({
    clues: clues ?? [],
    teams: (teams ?? []).map((t) => {
      const cur = (active ?? []).find((a) => a.team_id === t.id) as
        | { location_verified_at: string | null; clues: { order_index: number; title: string } | null }
        | undefined;
      return {
        id: t.id,
        name: t.name,
        team_uid: t.team_uid,
        status: t.status,
        flagged: t.flagged,
        warning_count: t.warning_count,
        score: lb.get(t.id)?.score ?? 0,
        completed: lb.get(t.id)?.completed ?? 0,
        current_clue: cur?.clues?.order_index ?? null,
        current_verified: Boolean(cur?.location_verified_at),
        last: lastFix(show, t, liveBy.get(t.id)),
        outside_campus: Boolean(liveBy.get(t.id)?.outside_campus),
      };
    }),
    verifications: verifs ?? [],
    submissions: subs ?? [],
    privacy: {
      share_last_location: show,
      periodic_updates: settings.gps.periodic_updates,
      live_tracking: settings.gps.live_tracking,
      live_interval_seconds: settings.gps.live_interval_seconds,
      campus_radius_m: settings.gps.campus_radius_m,
      retention_hours: settings.gps.retention_hours,
    },
  });
});

type Fix = { lat: number; lng: number; accuracy: number | null; at: string | null; live: boolean };

/** Newest of: the live-tracking fix and the last GPS verification / opt-in ping. */
function lastFix(
  show: boolean,
  t: { last_lat: number | null; last_lng: number | null; last_accuracy: number | null; last_location_at: string | null },
  live?: { lat: number; lng: number; accuracy: number | null; updated_at: string },
): Fix | null {
  if (!show) return null;
  const a: Fix | null = live ? { lat: live.lat, lng: live.lng, accuracy: live.accuracy, at: live.updated_at, live: true } : null;
  const b: Fix | null = t.last_lat != null && t.last_lng != null ? { lat: t.last_lat, lng: t.last_lng, accuracy: t.last_accuracy, at: t.last_location_at, live: false } : null;
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a.at ?? "0") >= Date.parse(b.at ?? "0") ? a : b;
}
