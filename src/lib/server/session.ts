import "server-only";
import { createHmac } from "crypto";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { HttpError } from "./http";

/**
 * Internal password of a team account, derived from the account email with a
 * server-only secret (the service role key). It is never stored, shown or
 * sent to the browser: teams only ever type their 6-character code.
 */
export function teamPassword(email: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new HttpError(503, "Backend not configured.");
  return "Hx1-" + createHmac("sha256", secret).update(`huntx-team:${email.toLowerCase()}`).digest("base64url");
}

const busy = () =>
  new HttpError(429, "Lots of people are signing in right now. Retrying in a few seconds…", { retry_after_s: 10, busy: true });

/**
 * Starts a session for a team account on THIS phone (cookie-bound client).
 *
 * Uses the team's internal password, so several members of the same team can
 * sign in at the same moment. (The old one-time magic-link token didn't allow
 * that: each new token cancelled the previous one, so teammates logging in
 * together failed.) Accounts made before this change get their internal
 * password set on first use.
 */
export async function signInTeam(email: string, userId: string) {
  const sb = createServerSupabase();
  const password = teamPassword(email);
  const first = await sb.auth.signInWithPassword({ email, password });
  if (!first.error) return;
  if (first.error.status === 429) throw busy();

  // Older account (random internal password): set the derived one, then retry.
  const db = getAdminSupabase();
  const { error: upErr } = await db.auth.admin.updateUserById(userId, { password });
  if (upErr) {
    console.error("[session] set team password", upErr);
    throw new HttpError(500, "Could not start your session. Please retry.");
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await sb.auth.signInWithPassword({ email, password });
    if (!r.error) return;
    if (r.error.status === 429) throw busy();
    console.error("[session] signInWithPassword", r.error);
    await new Promise((res) => setTimeout(res, 300 + Math.random() * 500));
  }
  throw new HttpError(500, "Could not start your session. Please retry.");
}

/** Normalises user-typed codes: "k7p-q2m " -> "K7PQ2M". */
export function normaliseCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}
