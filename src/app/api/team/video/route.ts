import { randomUUID } from "crypto";
import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireTeam } from "@/lib/server/auth";
import { stateAfterAction } from "@/lib/server/team-state";
import { rateLimit } from "@/lib/server/rate-limit";
import { afterSubmission, checkEligibility, timeFlags } from "@/lib/server/submission";
import { VIDEO_MIME, baseMime } from "@/lib/media";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const initSchema = z.object({
  action: z.literal("init"),
  clue_id: z.string().uuid(),
  mime: z.string().max(100),
  size: z.number().int().positive(),
});
const finalizeSchema = z.object({
  action: z.literal("finalize"),
  clue_id: z.string().uuid(),
  path: z.string().max(300),
  captured_at: z.number().finite().nullable().optional(),
  duration_s: z.number().finite().min(0).max(3600).nullable().optional(),
  source: z.enum(["camera", "gallery"]).default("camera"),
  lat: z.number().finite().min(-90).max(90).nullable().optional(),
  lng: z.number().finite().min(-180).max(180).nullable().optional(),
  accuracy: z.number().finite().min(0).max(100000).nullable().optional(),
});
const schema = z.discriminatedUnion("action", [initSchema, finalizeSchema]);

/**
 * Video capture in two steps, so large files never pass through the server
 * (serverless request bodies are limited to a few MB):
 *   init     – checks every rule, then returns a one-time signed upload URL
 *              for the PRIVATE bucket; the browser uploads straight to it.
 *   finalize – checks the uploaded object (owner path, size, type), then
 *              records the submission exactly like a photo.
 */
export const POST = route(async (req) => {
  const ctx = await requireTeam();
  const { db, team, event, settings } = ctx;
  const body = await parseBody(req, schema);
  const maxBytes = settings.photo.max_video_mb * 1024 * 1024;

  if (body.action === "init") {
    rateLimit(`video-init:${team.id}`, 6, 60_000);
    const mime = baseMime(body.mime);
    if (!(VIDEO_MIME as readonly string[]).includes(mime)) throw new HttpError(415, "Unsupported video format.");
    if (body.size > maxBytes) throw new HttpError(413, `Video must be under ${settings.photo.max_video_mb} MB. Record a shorter clip.`);
    const { clue } = await checkEligibility(ctx, body.clue_id, "video");
    const ext = mime === "video/mp4" ? "mp4" : mime === "video/quicktime" ? "mov" : "webm";
    const path = `${event.id}/${team.id}/${clue.id}/${randomUUID()}.${ext}`;
    const { data, error } = await db.storage.from("submissions").createSignedUploadUrl(path);
    if (error || !data) throw new HttpError(500, "Could not prepare the upload. Please retry.");
    return json({ path, token: data.token, mime });
  }

  rateLimit(`video-fin:${team.id}`, 6, 60_000);
  const prefix = `${event.id}/${team.id}/${body.clue_id}/`;
  if (!body.path.startsWith(prefix) || body.path.includes("..")) throw new HttpError(400, "Invalid upload path.");
  if (body.source === "gallery" && !settings.photo.allow_gallery_upload) {
    throw new HttpError(403, "Gallery uploads are disabled. Use the in-app camera.");
  }
  const name = body.path.slice(prefix.length);
  const { data: listed } = await db.storage.from("submissions").list(prefix.slice(0, -1), { search: name, limit: 5 });
  const obj = listed?.find((o) => o.name === name);
  if (!obj) throw new HttpError(400, "Upload not found. Please retry.");
  const meta = (obj.metadata ?? {}) as { size?: number; mimetype?: string };
  const size = Number(meta.size ?? 0);
  const mime = baseMime(String(meta.mimetype ?? ""));
  const reject = async (status: number, msg: string) => {
    await db.storage.from("submissions").remove([body.path]);
    throw new HttpError(status, msg);
  };
  if (!size || size > maxBytes) await reject(413, `Video must be under ${settings.photo.max_video_mb} MB.`);
  if (!(VIDEO_MIME as readonly string[]).includes(mime)) await reject(415, "Unsupported video format.");

  let elig;
  try {
    elig = await checkEligibility(ctx, body.clue_id, "video");
  } catch (e) {
    await db.storage.from("submissions").remove([body.path]);
    throw e;
  }
  const flags = timeFlags(body.captured_at ?? null, body.source ?? "camera");
  if (body.duration_s != null && body.duration_s > settings.photo.max_video_seconds + 3) {
    flags.push(`Video longer than ${settings.photo.max_video_seconds}s`);
  }
  const { data: sub, error } = await db
    .from("photo_submissions")
    .insert({
      team_id: team.id,
      clue_id: body.clue_id,
      storage_path: body.path,
      sha256: `video:${body.path}`,
      mime,
      file_size: size,
      media_kind: "video",
      duration_s: body.duration_s ?? null,
      source: body.source,
      captured_at: body.captured_at ? new Date(body.captured_at).toISOString() : null,
      lat: body.lat ?? null,
      lng: body.lng ?? null,
      accuracy: body.accuracy ?? null,
      location_verified: Boolean(elig.progress.location_verified_at),
      is_late: elig.isLate,
      status: "pending",
      flag_reasons: flags,
    })
    .select("id,status,created_at")
    .single();
  if (error || !sub) {
    await db.storage.from("submissions").remove([body.path]);
    if (error?.code === "23505") throw new HttpError(409, "A video for this clue is already submitted.");
    throw new HttpError(500, "Could not save submission.");
  }
  await afterSubmission(ctx, elig, "video", { status: "pending", flags });
  return json({ ok: true, submission: sub, late: elig.isLate, flagged: false, state: await stateAfterAction(ctx) }, 201);
});
