import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireTeam } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rate-limit";
import { syncTeamProgress } from "@/lib/server/progress";
import { eventPhase } from "@/lib/event-time";
import { notify } from "@/lib/server/notify";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open") }),
  z.object({ action: z.literal("burn"), reason: z.enum(["left_page", "screenshot", "copy"]) }),
]);

const REASON_TEXT = {
  left_page: "left the hunt page while the clue was open",
  screenshot: "pressed a screenshot shortcut while the clue was open",
  copy: "tried to copy the clue",
  limit: "used every allowed view",
} as const;

/**
 * Protected clue viewer.
 *  open – returns the clue text/image for ONE timed view and counts it.
 *         After the last allowed view the clue vanishes for this team.
 *  burn – the page reports that the team left the page (or pressed a
 *         screenshot key) while the clue was on screen: the clue vanishes and
 *         organisers are alerted. Only an organiser can bring it back.
 * A web page cannot see another phone's camera; these rules make copying the
 * clue slow and traceable, they do not make it impossible.
 */
export const POST = route(async (req) => {
  const ctx = await requireTeam();
  const { db, team, event, settings } = ctx;
  rateLimit(`reveal:${team.id}`, 20, 60_000);
  const body = await parseBody(req, schema);
  const prot = settings.protection;
  if (!prot.enabled) throw new HttpError(400, "Clue protection is off.");
  if (eventPhase(event) !== "live") throw new HttpError(409, "The hunt is not live.");
  if (team.status !== "active") throw new HttpError(403, "Your team cannot play right now.");

  const sync = await syncTeamProgress(db, team, event, settings);
  const p = sync.active;
  if (!p) throw new HttpError(409, "No active clue.");
  const clue = sync.clues.find((c) => c.id === p.clue_id);
  if (!clue) throw new HttpError(409, "Active clue not found.");

  const burn = async (reason: keyof typeof REASON_TEXT) => {
    const { data } = await db
      .from("team_progress")
      .update({ burned_at: new Date().toISOString(), burned_reason: reason })
      .eq("id", p.id)
      .is("burned_at", null)
      .select("id");
    if (!data?.length) return;
    await db.from("anti_cheat_events").insert({
      event_id: event.id,
      team_id: team.id,
      type: reason === "screenshot" ? "screenshot_attempt" : "clue_burned",
      counted: false,
      user_agent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
      meta: { clue: clue.order_index, reason },
    });
    await notify(db, {
      event_id: event.id,
      team,
      type: "clue_burned",
      severity: reason === "limit" ? "warning" : "critical",
      clue_number: clue.order_index,
      message: `🔥 Team ${team.name} – Clue ${clue.order_index} vanished: ${REASON_TEXT[reason]}. Restore it from Teams → Manage if you want.`,
    });
  };

  if (body.action === "burn") {
    if (!prot.burn_on_leave) return json({ burned: false });
    // only when a view was actually open a moment ago
    const since = new Date(Date.now() - (prot.reveal_seconds + 20) * 1000).toISOString();
    const { data: recent } = await db
      .from("anti_cheat_events")
      .select("id")
      .eq("team_id", team.id)
      .eq("type", "clue_reveal")
      .gte("created_at", since)
      .limit(1);
    if (!recent?.length) return json({ burned: false });
    await burn(body.reason);
    return json({ burned: true });
  }

  if (p.burned_at) {
    throw new HttpError(410, "This clue has vanished. Ask an organiser to restore it.", { burned: true, reason: p.burned_reason });
  }
  const used = p.reveal_count ?? 0;
  if (used >= prot.max_reveals) {
    await burn("limit");
    throw new HttpError(410, "You have used every view of this clue. Ask an organiser to restore it.", { burned: true, reason: "limit" });
  }
  const { data: claimed } = await db
    .from("team_progress")
    .update({ reveal_count: used + 1 })
    .eq("id", p.id)
    .eq("reveal_count", used)
    .select("reveal_count")
    .maybeSingle();
  if (!claimed) throw new HttpError(409, "Please try again.");

  await db.from("anti_cheat_events").insert({
    event_id: event.id,
    team_id: team.id,
    type: "clue_reveal",
    counted: false,
    meta: { clue: clue.order_index, view: used + 1 },
  });
  if (used + 1 === prot.max_reveals) {
    await notify(db, {
      event_id: event.id,
      team,
      type: "clue_last_view",
      severity: "info",
      clue_number: clue.order_index,
      message: `👁️ Team ${team.name} – Opened the last allowed view of Clue ${clue.order_index}.`,
    });
  }

  let imageUrl: string | null = null;
  if (clue.image_path) {
    const { data: signed } = await db.storage.from("clue-media").createSignedUrl(clue.image_path, prot.reveal_seconds + 30);
    imageUrl = signed?.signedUrl ?? null;
  }
  return json({
    body: clue.body,
    body_alt: clue.body_alt,
    image_url: imageUrl,
    seconds: prot.reveal_seconds,
    reveals_used: used + 1,
    max_reveals: prot.max_reveals,
  });
});
