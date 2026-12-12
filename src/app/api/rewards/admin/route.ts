import { z } from "zod";
import { HttpError, json, parseBody, route } from "@/lib/server/http";
import { requireAdmin } from "@/lib/server/auth";
import { newVoucherCode, requirePhone } from "@/lib/server/rewards";

export const dynamic = "force-dynamic";

/** All vouchers, newest first (organisers only). */
export const GET = route(async () => {
  const { db } = await requireAdmin("reviewer");
  const { data, error } = await db.from("reward_vouchers").select("*").order("created_at", { ascending: false }).limit(2000);
  if (error) throw new HttpError(500, "Could not load vouchers. Has the rewards table been created?");
  return json({ vouchers: data ?? [] });
});

const winnerSchema = z.object({
  winner_name: z.string().trim().min(1, "Winner name is required").max(120),
  phone: z.string().trim().min(6, "Mobile number is required").max(20),
  competition: z.string().trim().max(120).optional().default(""),
  position: z.number().int().min(1).max(3).nullable().optional().default(null),
  reward: z.string().trim().min(1, "Write the reward").max(500),
  note: z.string().trim().max(500).optional().default(""),
});

const createSchema = z.object({ winners: z.array(winnerSchema).min(1).max(50) });

/** Add one or more winners (e.g. the top 3 of a competition) in one go. */
export const POST = route(async (req) => {
  const { db, user } = await requireAdmin("organiser");
  const { winners } = await parseBody(req, createSchema);
  const rows = winners.map((w) => ({
    winner_name: w.winner_name,
    phone: requirePhone(w.phone),
    competition: w.competition,
    position: w.position,
    reward: w.reward,
    note: w.note || null,
    code: newVoucherCode(),
    created_by: user.id,
  }));
  const { data, error } = await db.from("reward_vouchers").insert(rows).select("*");
  if (error) {
    // a code clash is astronomically unlikely; just ask to retry
    throw new HttpError(500, error.code === "23505" ? "Please press Save again." : "Could not save the winners.");
  }
  return json({ vouchers: data }, 201);
});
