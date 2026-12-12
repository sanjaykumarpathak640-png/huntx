import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/auth";
import { getAdminSupabase, hasServiceRole } from "@/lib/supabase/admin";
import { rewardsBase } from "@/lib/rewards-host";
import { RewardsAdmin } from "./rewards-admin";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "Admin · Cultural Winner Rewards" } };

/** Only Cultural Section organiser accounts (same as the hunt's admins) get in. */
export default async function RewardsAdminPage() {
  const base = rewardsBase(headers().get("host"));
  if (!hasServiceRole()) redirect(`${base}/admin/login`);
  const user = await getSessionUser();
  if (!user) redirect(`${base}/admin/login`);
  const { data: admin } = await getAdminSupabase().from("admins").select("role").eq("user_id", user.id).maybeSingle();
  if (!admin) redirect(`${base}/admin/login?denied=1`);
  return <RewardsAdmin base={base} email={user.email ?? ""} canEdit={admin.role !== "reviewer"} />;
}
