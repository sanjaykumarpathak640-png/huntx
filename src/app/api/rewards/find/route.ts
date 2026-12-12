import { z } from "zod";
import { HttpError, clientIp, json, parseBody, route } from "@/lib/server/http";
import { checkLimit, rateLimit, recordFailure } from "@/lib/server/rate-limit";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { nameMatches, requirePhone, winnerView, type VoucherRow } from "@/lib/server/rewards";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(120),
  phone: z.string().trim().min(6).max(20),
});

const NOT_FOUND = "No reward found for this name and number. Use the same name and mobile number you gave the organisers.";

/**
 * A winner types their name + mobile number. Only an exact phone match with a
 * matching name returns vouchers; any miss gives the same answer, so nobody
 * can probe which numbers are winners. Wrong tries are limited per network
 * and per number (campus Wi-Fi shares one IP, so successes aren't counted).
 */
export const POST = route(async (req) => {
  const ip = clientIp(req);
  rateLimit(`rw-find:${ip}`, 300, 60_000);
  const { name, phone: rawPhone } = await parseBody(req, schema);
  const phone = requirePhone(rawPhone);
  checkLimit(`rw-bad:${ip}`, 40, 10 * 60_000);
  checkLimit(`rw-bad-phone:${phone}`, 8, 10 * 60_000);

  const { data, error } = await getAdminSupabase()
    .from("reward_vouchers")
    .select("*")
    .eq("phone", phone)
    .order("created_at", { ascending: true });
  if (error) throw new HttpError(500, "Could not look up rewards. Please try again.");
  const mine = ((data ?? []) as VoucherRow[]).filter((v) => nameMatches(name, v.winner_name));
  if (!mine.length) {
    recordFailure(`rw-bad:${ip}`);
    recordFailure(`rw-bad-phone:${phone}`);
    throw new HttpError(404, NOT_FOUND);
  }
  return json({ vouchers: mine.map(winnerView) });
});
