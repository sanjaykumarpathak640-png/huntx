import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdmin } from "@/lib/server/auth";
import { requirePhone } from "@/lib/server/rewards";
import { deleteVoucher, getVoucher, saveVoucher } from "@/lib/server/rewards-store";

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
  await requireAdmin("organiser");
  const b = await parseBody(req, schema);
  const v = await getVoucher(params.id);
  if (!v) throw new HttpError(404, "Voucher not found.");
  const before = v.phone;
  const now = new Date().toISOString();
  switch (b.action) {
    case "mark_given":
      v.claimed_at = now;
      break;
    case "unmark_given":
      v.claimed_at = null;
      break;
    case "reset_scratch":
      v.revealed_at = null;
      v.claimed_at = null;
      break;
    default:
      if (b.winner_name !== undefined) v.winner_name = b.winner_name;
      if (b.phone !== undefined) v.phone = requirePhone(b.phone);
      if (b.competition !== undefined) v.competition = b.competition;
      if (b.position !== undefined) v.position = b.position;
      if (b.reward !== undefined) v.reward = b.reward;
      if (b.note !== undefined) v.note = b.note || null;
  }
  return json({ voucher: await saveVoucher(v, before) });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  await requireAdmin("organiser");
  const v = await getVoucher(params.id);
  if (!v) throw new HttpError(404, "Voucher not found.");
  await deleteVoucher(v);
  return json({ ok: true });
});
