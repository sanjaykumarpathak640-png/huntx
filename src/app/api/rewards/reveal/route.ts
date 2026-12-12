import { z } from "zod";
import { HttpError, clientIp, json, parseBody, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { nameMatches, requirePhone, winnerView } from "@/lib/server/rewards";
import { getVoucher, saveVoucher } from "@/lib/server/rewards-store";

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
  const v = await getVoucher(id, phone);
  if (!v || !nameMatches(name, v.winner_name)) throw new HttpError(404, "Voucher not found.");
  if (!v.revealed_at) {
    v.revealed_at = new Date().toISOString();
    await saveVoucher(v, v.phone);
  }
  return json({ voucher: winnerView(v) });
});
