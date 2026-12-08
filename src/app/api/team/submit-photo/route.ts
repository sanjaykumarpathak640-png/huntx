import { createHash, randomUUID } from "crypto";
import { HttpError, json, route } from "@/lib/server/http";
import { requireTeam } from "@/lib/server/auth";
import { stateAfterAction } from "@/lib/server/team-state";
import { rateLimit } from "@/lib/server/rate-limit";
import { afterSubmission, checkEligibility, timeFlags } from "@/lib/server/submission";
import { thumbPath } from "@/lib/server/signed-urls";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function sniffMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

const numOrNull = (v: FormDataEntryValue | null) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Photo upload. The file is uploaded by the server into a PRIVATE bucket
 * (no public URLs). Every rule (event live, clue unlocked, GPS-before-photo,
 * deadline, one live photo per clue, duplicate image) is enforced here.
 * Metadata is recorded for organiser review — it is NOT proof by itself.
 */
export const POST = route(async (req) => {
  const ctx = await requireTeam();
  const { db, team, event, settings } = ctx;
  rateLimit(`photo:${team.id}`, 4, 60_000);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Expected multipart form data.");
  }
  const file = form.get("photo");
  const clueId = String(form.get("clue_id") ?? "");
  const source = String(form.get("source") ?? "camera") === "gallery" ? "gallery" : "camera";
  const capturedAtRaw = numOrNull(form.get("captured_at"));
  const lat = numOrNull(form.get("lat"));
  const lng = numOrNull(form.get("lng"));
  const accuracy = numOrNull(form.get("accuracy"));

  if (!(file instanceof Blob)) throw new HttpError(400, "Photo missing.");
  if (source === "gallery" && !settings.photo.allow_gallery_upload) {
    throw new HttpError(403, "Gallery uploads are disabled. Use the in-app camera.");
  }
  const maxBytes = settings.photo.max_size_mb * 1024 * 1024;
  if (file.size === 0 || file.size > maxBytes) throw new HttpError(413, `Photo must be under ${settings.photo.max_size_mb} MB.`);

  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniffMime(buf);
  if (!mime) throw new HttpError(415, "Unsupported image format.");

  const sha256 = createHash("sha256").update(buf).digest("hex");
  // independent checks run together
  const [elig, { data: dup }] = await Promise.all([
    checkEligibility(ctx, clueId, "photo"),
    db.from("photo_submissions").select("id,team_id").eq("sha256", sha256).limit(1),
  ]);
  const { clue, progress } = elig;

  const flags = timeFlags(capturedAtRaw, source);
  if (dup?.length) {
    flags.push(dup[0].team_id === team.id ? "Identical image already submitted by this team" : "Identical image submitted by another team");
    await db.from("anti_cheat_events").insert({
      event_id: event.id,
      team_id: team.id,
      type: "suspicious_submission",
      counted: false,
      meta: { reason: "duplicate_image", clue: clue.order_index },
    });
  }

  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `${event.id}/${team.id}/${clue.id}/${randomUUID()}.${ext}`;
  // Small preview made by the phone (for the organisers' photo grid). Optional.
  const thumbFile = form.get("thumb");
  let thumb: Buffer | null = null;
  if (thumbFile instanceof Blob && thumbFile.size > 0 && thumbFile.size <= 200 * 1024) {
    const t = Buffer.from(await thumbFile.arrayBuffer());
    if (sniffMime(t) === "image/jpeg") thumb = t;
  }
  const [up] = await Promise.all([
    db.storage.from("submissions").upload(path, buf, { contentType: mime, upsert: false }),
    thumb
      ? db.storage
          .from("submissions")
          .upload(thumbPath(path), thumb, { contentType: "image/jpeg", upsert: true })
          .catch(() => null)
      : null,
  ]);
  if (up.error) {
    console.error("[upload]", up.error);
    throw new HttpError(500, "Upload failed. Please retry.");
  }

  const status = flags.some((f) => f.startsWith("Identical")) ? "flagged" : "pending";
  const { data: sub, error } = await db
    .from("photo_submissions")
    .insert({
      team_id: team.id,
      clue_id: clue.id,
      storage_path: path,
      sha256,
      mime,
      file_size: buf.length,
      media_kind: "photo",
      source,
      captured_at: capturedAtRaw ? new Date(capturedAtRaw).toISOString() : null,
      lat,
      lng,
      accuracy,
      location_verified: Boolean(progress.location_verified_at),
      is_late: elig.isLate,
      status,
      flag_reasons: flags,
    })
    .select("id,status,created_at")
    .single();
  if (error || !sub) {
    await db.storage.from("submissions").remove([path, thumbPath(path)]);
    if (error?.code === "23505") throw new HttpError(409, "A photo for this clue is already submitted.");
    throw new HttpError(500, "Could not save submission.");
  }

  await afterSubmission(ctx, elig, "photo", { status, flags });
  return json({ ok: true, submission: sub, late: elig.isLate, flagged: status === "flagged", state: await stateAfterAction(ctx) }, 201);
});
