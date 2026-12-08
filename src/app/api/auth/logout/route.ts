import { json, route } from "@/lib/server/http";
import { createServerSupabase } from "@/lib/supabase/server";
import { forgetSessionUser } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export const POST = route(async () => {
  forgetSessionUser();
  await createServerSupabase().auth.signOut();
  return json({ ok: true });
});
