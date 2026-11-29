import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireTeam } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rate-limit";
import { eventPhase } from "@/lib/event-time";
import { IIT_PATNA, haversine } from "@/lib/geo";
import { notify } from "@/lib/server/notify";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("fix"),
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    accuracy: z.number().finite().min(0).max(100000),
    speed: z.number().finite().min(0).max(1000).nullable().optional(),
    heading: z.number().finite().min(0).max(360).nullable().optional(),
  }),
  z.object({ kind: z.literal("denied"), reason: z.string().max(120).optional() }),
]);

/**
 * Live team position for the organisers' campus map, sent every few seconds
 * while the hunt is live (teams agree to this when they register).
 * Writes the latest fix to team_live_locations (pushed to admin maps via
 * Realtime) and keeps a short trail in location_pings.
 */
export const POST = route(async (req) => {
  const { db, team, event, settings } = await requireTeam();
  if (!settings.gps.live_tracking) throw new HttpError(403, "Live tracking is off.");
  if (eventPhase(event) !== "live" || team.status !== "active") return json({ ok: false, skipped: true });
  rateLimit(`live:${team.id}`, 12, 60_000);
  const body = await parseBody(req, schema);

  if (body.kind === "denied") {
    const since = new Date(Date.now() - 5 * 60_000).toISOString();
    const { data: recent } = await db
      .from("anti_cheat_events")
      .select("id")
      .eq("team_id", team.id)
      .eq("type", "location_denied")
      .gte("created_at", since)
      .limit(1);
    if (!recent?.length) {
      await db.from("anti_cheat_events").insert({ event_id: event.id, team_id: team.id, type: "location_denied", counted: false, meta: { reason: body.reason ?? "" } });
      await notify(db, {
        event_id: event.id,
        team,
        type: "location_off",
        severity: "warning",
        message: `📵 Team ${team.name} – Live location is OFF (${body.reason || "permission denied"}). They are not visible on the map.`,
      });
    }
    return json({ ok: true });
  }

  const { data: prev } = await db.from("team_live_locations").select("outside_campus,updated_at").eq("team_id", team.id).maybeSingle();
  const distance = haversine(IIT_PATNA.lat, IIT_PATNA.lng, body.lat, body.lng);
  // only trust "outside" when the fix is reasonably precise
  const outside = distance > settings.gps.campus_radius_m && body.accuracy < 200;
  const now = new Date().toISOString();
  await db.from("team_live_locations").upsert({
    team_id: team.id,
    event_id: event.id,
    lat: body.lat,
    lng: body.lng,
    accuracy: body.accuracy,
    speed: body.speed ?? null,
    heading: body.heading ?? null,
    outside_campus: outside,
    updated_at: now,
  });
  await db.from("location_pings").insert({ team_id: team.id, lat: body.lat, lng: body.lng, accuracy: body.accuracy });

  const wasOutside = Boolean(prev?.outside_campus);
  if (outside && !wasOutside) {
    await db.from("anti_cheat_events").insert({
      event_id: event.id,
      team_id: team.id,
      type: "left_campus",
      counted: false,
      meta: { distance_m: Math.round(distance) },
    });
    await notify(db, {
      event_id: event.id,
      team,
      type: "left_campus",
      severity: "critical",
      message: `🚧 Team ${team.name} – Left the IIT Patna campus area (${(distance / 1000).toFixed(1)} km from centre).`,
    });
  } else if (!outside && wasOutside) {
    await notify(db, { event_id: event.id, team, type: "back_on_campus", severity: "info", message: `↩️ Team ${team.name} – Back inside the campus area.` });
  }
  return json({ ok: true, outside });
});
