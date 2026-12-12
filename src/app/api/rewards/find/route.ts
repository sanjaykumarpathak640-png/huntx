import { z } from "zod";
import { HttpError, clientIp, json, parseBody, route } from "@/lib/server/http";
import { checkLimit, rateLimit, recordFailure } from "@/lib/server/rate-limit";
import { nameMatches, requirePhone, winnerView } from "@/lib/server/rewards";
import { vouchersForPhone, warmUp } from "@/lib/server/rewards-store";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(120),
  phone: z.string().trim().min(6).max(20),
});

const NOT_FOUND = "No reward found for this name and number. Use the same name and mobile number you gave the organisers.";

/** Called when the winner page opens, so the first real lookup isn't a cold start. */
export const GET = route(async () => {
  await warmUp();
  return json({ ok: true }, 200, { "cache-control": "no-store" });
});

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

  const mine = (await vouchersForPhone(phone)).filter((v) => nameMatches(name, v.winner_name));
  if (!mine.length) {
    recordFailure(`rw-bad:${ip}`);
    recordFailure(`rw-bad-phone:${phone}`);
    throw new HttpError(404, NOT_FOUND);
  }
  return json({ vouchers: mine.map(winnerView) });
});
