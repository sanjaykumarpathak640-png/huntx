import "server-only";
import { getAdminSupabase, hasServiceRole } from "@/lib/supabase/admin";
import { loadCurrentEvent } from "./auth";
import { onAdminChange } from "./cache";
import { eventPhase, remainingMs } from "@/lib/event-time";
import type { Phase } from "@/lib/types";

export interface PublicEvent {
  configured: boolean;
  serverNow: number;
  event: null | {
    name: string;
    description: string | null;
    venue: string;
    rules: string[];
    start_at: string;
    end_at: string;
    phase: Phase;
    remaining_ms: number;
    teams: number;
    clues: number;
    registration_open: boolean;
    /** why "New team" is unavailable: the event is over, or organisers closed sign-ups */
    registration_closed_reason: "ended" | "closed" | null;
  };
}

let last: { at: number; value: PublicEvent } | null = null;
let inflight: Promise<PublicEvent> | null = null;
onAdminChange(() => {
  last = null;
});

/**
 * Cached for 5 s per server instance and shared by requests arriving together,
 * so 100 people opening /join at once cost one database round trip. If the
 * database is slow (over 4 s) the last good answer is used instead of hanging.
 */
export async function getPublicEvent(): Promise<PublicEvent> {
  const now = Date.now();
  if (last && now - last.at < 5000) return withNow(last.value, now);
  if (!inflight) {
    inflight = loadPublicEvent()
      .then((v) => {
        if (v.event || !v.configured) last = { at: Date.now(), value: v };
        return v;
      })
      .finally(() => {
        inflight = null;
      });
  }
  if (!last) return inflight;
  const stale = last.value;
  return Promise.race([
    inflight,
    new Promise<PublicEvent>((r) => setTimeout(() => r(withNow(stale, Date.now())), 4000)),
  ]);
}

function withNow(v: PublicEvent, serverNow: number): PublicEvent {
  if (!v.event) return { ...v, serverNow };
  const e = v.event;
  // keep phase and remaining time honest while serving a cached copy
  let phase = e.phase;
  if (phase === "upcoming" && serverNow >= Date.parse(e.start_at)) phase = "live";
  if (phase === "live" && serverNow >= Date.parse(e.end_at)) phase = "ended";
  const remaining_ms = phase === "live" ? Math.max(0, Date.parse(e.end_at) - serverNow) : e.remaining_ms;
  const ended = phase === "ended";
  return {
    ...v,
    serverNow,
    event: {
      ...e,
      phase,
      remaining_ms,
      registration_open: e.registration_open && !ended,
      registration_closed_reason: ended ? "ended" : e.registration_closed_reason,
    },
  };
}

async function loadPublicEvent(): Promise<PublicEvent> {
  const serverNow = Date.now();
  if (!hasServiceRole()) return { configured: false, serverNow, event: null };
  try {
    const db = getAdminSupabase();
    const current = await loadCurrentEvent(db);
    if (!current) return { configured: true, serverNow, event: null };
    const { event, settings } = current;
    const [{ count: teams }, { count: clues }] = await Promise.all([
      db.from("teams").select("id", { count: "exact", head: true }).eq("event_id", event.id).not("status", "in", "(disabled,pending)"),
      db.from("clues").select("id", { count: "exact", head: true }).eq("event_id", event.id).eq("is_active", true),
    ]);
    const phase = eventPhase(event, serverNow);
    return {
      configured: true,
      serverNow,
      event: {
        name: event.name,
        description: event.description,
        venue: event.venue,
        rules: event.rules ?? [],
        start_at: event.start_at,
        end_at: event.end_at,
        phase,
        remaining_ms: remainingMs(event, serverNow),
        teams: teams ?? 0,
        clues: clues ?? 0,
        registration_open: settings.registration_open && phase !== "ended",
        registration_closed_reason: phase === "ended" ? "ended" : !settings.registration_open ? "closed" : null,
      },
    };
  } catch (e) {
    console.error("[public-event]", e);
    return { configured: true, serverNow, event: null };
  }
}

