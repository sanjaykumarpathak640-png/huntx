import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdmin } from "@/lib/server/auth";
import { requirePhone } from "@/lib/server/rewards";

export const dynamic = "force-dynamic";
type Ctx = { params: { id: string } };

const schema = z.object({
  action: z.enum(["update", "mark_given", "unmark_given", "reset_scratch"]),
  winner_name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
  competition: z.string().trim().max(120).optional(),
  position: z.number().int().min(1).max(3).nullable().optional(),
  reward: z.string().trim().min(1).max(500).optional(),
  note: z.string().trim().max(500).optional(),
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const { db } = await requireAdmin("organiser");
  const b = await parseBody(req, schema);
  const now = new Date().toISOString();
  let patch: Record<string, unknown>;
  switch (b.action) {
    case "mark_given":
      patch = { claimed_at: now };
      break;
    case "unmark_given":
      patch = { claimed_at: null };
      break;
    case "reset_scratch":
      patch = { revealed_at: null, claimed_at: null };
      break;
    default:
      patch = {
        ...(b.winner_name !== undefined && { winner_name: b.winner_name }),
        ...(b.phone !== undefined && { phone: requirePhone(b.phone) }),
        ...(b.competition !== undefined && { competition: b.competition }),
        ...(b.position !== undefined && { position: b.position }),
        ...(b.reward !== undefined && { reward: b.reward }),
        ...(b.note !== undefined && { note: b.note || null }),
      };
  }
  const { data, error } = await db
    .from("reward_vouchers")
    .update({ ...patch, updated_at: now })
    .eq("id", params.id)
    .select("*")
    .maybeSingle();
  if (error) throw new HttpError(500, "Could not save.");
  if (!data) throw new HttpError(404, "Voucher not found.");
  return json({ voucher: data });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const { db } = await requireAdmin("organiser");
  const { error } = await db.from("reward_vouchers").delete().eq("id", params.id);
  if (error) throw new HttpError(500, "Could not delete.");
  return json({ ok: true });
});
