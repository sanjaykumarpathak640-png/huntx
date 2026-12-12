import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/server/auth";
import { getAdminSupabase, hasServiceRole } from "@/lib/supabase/admin";
import { rewardsBase } from "@/lib/rewards-host";
import { listVouchers } from "@/lib/server/rewards-store";
import { RewardsAdmin } from "./rewards-admin";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "Admin · Cultural Winner Rewards" } };

/** Only Cultural Section organiser accounts (same as the hunt's admins) get in. */
export default async function RewardsAdminPage() {
  const base = rewardsBase(headers().get("host"));
  if (!hasServiceRole()) redirect(`${base}/admin/login`);
  const user = await getSessionUser();
  if (!user) redirect(`${base}/admin/login`);
  // admin check and the voucher list load together; the page arrives with its data
  const [{ data: admin }, vouchers] = await Promise.all([
    getAdminSupabase().from("admins").select("role").eq("user_id", user.id).maybeSingle(),
    listVouchers().catch(() => null),
  ]);
  if (!admin) redirect(`${base}/admin/login?denied=1`);
  return <RewardsAdmin base={base} email={user.email ?? ""} canEdit={admin.role !== "reviewer"} initial={vouchers} />;
}
