import { redirect } from "next/navigation";
import { getSessionUser, loadCurrentEvent } from "@/lib/server/auth";
import { getAdminSupabase, hasServiceRole } from "@/lib/supabase/admin";
import { eventPhase } from "@/lib/event-time";
import { AdminShell } from "@/components/admin/admin-shell";
import type { AdminInitial, Notification } from "@/components/admin/admin-context";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

/**
 * Server-side gate: only users present in `admins` can render any admin page.
 * The dashboard's starting data (event, settings, alerts) is loaded here in
 * parallel and sent with the page, so the browser doesn't fetch it again.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!hasServiceRole()) redirect("/admin/login");
  const user = await getSessionUser();
  if (!user) redirect("/admin/login");
  const db = getAdminSupabase();
  const [{ data: admin }, current] = await Promise.all([
    db.from("admins").select("role").eq("user_id", user.id).maybeSingle(),
    loadCurrentEvent(db).catch(() => null),
  ]);
  if (!admin) redirect("/admin/login");

  let initial: AdminInitial | undefined;
  if (current) {
    const { data: notes } = await db
      .from("notifications")
      .select("*")
      .eq("event_id", current.event.id)
      .order("created_at", { ascending: false })
      .limit(300);
    initial = {
      event: { id: current.event.id, name: current.event.name, phase: eventPhase(current.event) },
      settings: current.settings,
      notifications: (notes ?? []) as Notification[],
    };
  } else {
    initial = { event: null, settings: null, notifications: [] };
  }

  return (
    <AdminShell email={user.email ?? ""} role={admin.role} initial={initial}>
      {children}
    </AdminShell>
  );
}
