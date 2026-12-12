import { z } from "zod";
import { HttpError, clientIp, json, parseBody, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { nameMatches, requirePhone, winnerView, type VoucherRow } from "@/lib/server/rewards";

export const dynamic = "force-dynamic";

const schema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(20),
});

/** The winner scratched the card: record it (first time only) and return the reward. */
export const POST = route(async (req) => {
  rateLimit(`rw-reveal:${clientIp(req)}`, 300, 60_000);
  const { id, name, phone: rawPhone } = await parseBody(req, schema);
  const phone = requirePhone(rawPhone);
  const db = getAdminSupabase();
  const { data } = await db.from("reward_vouchers").select("*").eq("id", id).eq("phone", phone).maybeSingle();
  const v = data as VoucherRow | null;
  if (!v || !nameMatches(name, v.winner_name)) throw new HttpError(404, "Voucher not found.");
  if (!v.revealed_at) {
    const now = new Date().toISOString();
    await db.from("reward_vouchers").update({ revealed_at: now }).eq("id", v.id).is("revealed_at", null);
    v.revealed_at = now;
  }
  return json({ voucher: winnerView(v) });
});
