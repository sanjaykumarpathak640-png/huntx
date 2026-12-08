import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createServerSupabase } from "@/lib/supabase/server";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { resolveSettings, type EventSettings } from "@/lib/settings";
import type { AdminRole, EventRow, TeamRow } from "@/lib/types";
import { HttpError } from "./http";
import { onAdminChange } from "./cache";
import { cookies } from "next/headers";
import { readSessionCookie } from "@/lib/session-cookie";

const ROLE_RANK: Record<AdminRole, number> = { reviewer: 1, organiser: 2, super_admin: 3 };

/**
 * Validated users, keyed by their exact access token. Supabase Auth is asked
 * once per token per server instance (then at most every USER_TTL_MS), instead
 * of on every request — each phone polls, so this removes an Auth round trip
 * from almost every call. Only tokens Supabase itself accepted are cached.
 */
const USER_TTL_MS = 60_000;
const userCache = new Map<string, { user: User; until: number }>();

function cacheUser(token: string, user: User, expSeconds?: number) {
  const until = Math.min(Date.now() + USER_TTL_MS, expSeconds ? expSeconds * 1000 : Infinity);
  if (userCache.size > 5000) {
    const now = Date.now();
    userCache.forEach((v, k) => v.until < now && userCache.delete(k));
    if (userCache.size > 5000) userCache.clear();
  }
  userCache.set(token, { user, until });
}

export async function getSessionUser(): Promise<User | null> {
  if (!isSupabaseConfigured()) return null;
  const session = readSessionCookie(cookies().getAll());
  const fresh = session && (!session.expires_at || session.expires_at * 1000 > Date.now() + 5000);
  if (session && fresh) {
    const hit = userCache.get(session.access_token);
    if (hit && hit.until > Date.now()) return hit.user;
    const { data, error } = await getAdminSupabase().auth.getUser(session.access_token); // validates the JWT with Supabase Auth
    if (data.user && !error) {
      cacheUser(session.access_token, data.user, session.expires_at);
      return data.user;
    }
    return null;
  }
  // Missing/expired token: let the cookie client refresh it (route handlers can save the new cookies).
  const { data } = await createServerSupabase().auth.getUser();
  return data.user ?? null;
}

/** Forget cached users for this token (sign-out). */
export function forgetSessionUser() {
  const session = readSessionCookie(cookies().getAll());
  if (session) userCache.delete(session.access_token);
}

export interface TeamContext {
  user: User;
  team: TeamRow;
  event: EventRow;
  settings: EventSettings;
  db: SupabaseClient;
}

export async function requireTeam(opts: { allowDisabled?: boolean } = {}): Promise<TeamContext> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Please sign in with your team account.");
  const db = getAdminSupabase();
  const [{ data: team }, current] = await Promise.all([
    db.from("teams").select("*").eq("auth_user_id", user.id).maybeSingle(),
    loadCurrentEvent(db),
  ]);
  if (!team) throw new HttpError(403, "This account is not linked to a team.");
  if (team.status === "disabled" && !opts.allowDisabled) {
    throw new HttpError(403, "Your team has been disabled by the organisers.");
  }
  // Team codes belong to ONE event. When organisers start a new event, teams
  // of earlier events are out: they register again and get a new code.
  if (!current || current.event.id !== team.event_id) {
    throw new HttpError(410, OLD_EVENT_MESSAGE, { old_event: true });
  }
  const { event, settings } = current;
  return { user, team: team as TeamRow, event, settings, db };
}

export const OLD_EVENT_MESSAGE = "This team code was for an earlier event. Please register your team again for the current hunt to get a new code.";

/** True when this team belongs to the event the site is running now. */
export async function isCurrentEventTeam(db: SupabaseClient, eventId: string) {
  const current = await loadCurrentEvent(db);
  return Boolean(current && current.event.id === eventId);
}

export interface AdminContext {
  user: User;
  role: AdminRole;
  db: SupabaseClient;
}

export async function requireAdmin(min: AdminRole = "reviewer"): Promise<AdminContext> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Admin sign-in required.");
  const db = getAdminSupabase();
  const { data: admin } = await db.from("admins").select("role").eq("user_id", user.id).maybeSingle();
  if (!admin) throw new HttpError(403, "Not an organiser account.");
  const role = admin.role as AdminRole;
  if (ROLE_RANK[role] < ROLE_RANK[min]) {
    throw new HttpError(403, `This action needs the "${min}" role or higher.`);
  }
  return { user, role, db };
}

export async function loadEvent(db: SupabaseClient, eventId: string) {
  const [{ data: event }, { data: s }] = await Promise.all([
    db.from("events").select("*").eq("id", eventId).single(),
    db.from("event_settings").select("settings").eq("event_id", eventId).maybeSingle(),
  ]);
  if (!event) throw new HttpError(404, "Event not found.");
  return { event: event as EventRow, settings: resolveSettings(s?.settings) };
}

/**
 * The running event + its settings. Every request needs it, so one copy is
 * kept per server instance for EVENT_TTL_MS (admin changes on this instance
 * clear it at once; other instances catch up within the TTL).
 */
const EVENT_TTL_MS = 3000;
let eventCache: { at: number; value: Promise<{ event: EventRow; settings: EventSettings } | null> } | null = null;

export function invalidateEventCache() {
  eventCache = null;
}
onAdminChange(invalidateEventCache);

export function loadCurrentEvent(db: SupabaseClient, opts: { fresh?: boolean } = {}) {
  if (!opts.fresh && eventCache && Date.now() - eventCache.at < EVENT_TTL_MS) return eventCache.value;
  const value = (async () => {
    const { data } = await db
      .from("events")
      .select("*, event_settings(settings)")
      .order("is_current", { ascending: false })
      .order("start_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    const { event_settings: es, ...event } = data as EventRow & { event_settings?: { settings: unknown } | { settings: unknown }[] | null };
    const raw = Array.isArray(es) ? es[0]?.settings : es?.settings;
    return { event: event as EventRow, settings: resolveSettings(raw as Parameters<typeof resolveSettings>[0]) };
  })();
  eventCache = { at: Date.now(), value };
  value.catch(() => {
    if (eventCache?.value === value) eventCache = null;
  });
  return value;
}
