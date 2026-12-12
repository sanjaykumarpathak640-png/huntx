"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { loadBrowserSupabase } from "@/lib/supabase/lazy";
import { useToast } from "@/components/toast";
import { api } from "@/lib/utils";
import type { AdminRole, Phase } from "@/lib/types";
import type { EventSettings } from "@/lib/settings";

export interface Notification {
  id: string;
  event_id: string;
  team_id: string | null;
  team_name: string | null;
  type: string;
  severity: "info" | "success" | "warning" | "critical";
  clue_number: number | null;
  message: string;
  read: boolean;
  created_at: string;
}

interface Ctx {
  role: AdminRole;
  email: string;
  event: { id: string; name: string; phase: Phase } | null;
  settings: EventSettings | null;
  notifications: Notification[];
  unread: number;
  tick: number; // increments on every realtime change → pages refetch
  realtime: "connecting" | "live" | "off";
  sound: boolean;
  setSound: (v: boolean) => void;
  /** system (desktop / phone) notifications while the dashboard is in the background */
  desktop: "unsupported" | "default" | "granted" | "denied";
  enableDesktop: () => Promise<void>;
  markRead: (ids: string[] | "all") => Promise<void>;
  refreshMeta: () => Promise<void>;
  can: (min: AdminRole) => boolean;
}

const AdminCtx = createContext<Ctx | null>(null);
export const useAdmin = () => {
  const c = useContext(AdminCtx);
  if (!c) throw new Error("useAdmin outside provider");
  return c;
};

const RANK: Record<AdminRole, number> = { reviewer: 1, organiser: 2, super_admin: 3 };

/** Alerts worth a system notification even when the dashboard tab is hidden. */
const PUSH_TYPES = new Set([
  "team_pending",
  "tab_switch",
  "fullscreen_exit",
  "returned",
  "left_campus",
  "location_off",
  "clue_burned",
  "suspicious_submission",
  "gps_suspicious",
  "team_flagged",
  "submissions_locked",
  "finished",
]);

function showSystem(title: string, opts: NotificationOptions) {
  try {
    const sn = new window.Notification(title, opts);
    sn.onclick = () => {
      window.focus();
      sn.close();
    };
  } catch {
    // Android Chrome only allows notifications through a service worker
    navigator.serviceWorker?.getRegistration().then((r) => r?.showNotification(title, opts)).catch(() => {});
  }
}

function systemNotify(n: Notification) {
  if (typeof window === "undefined" || !("Notification" in window) || window.Notification.permission !== "granted") return;
  if (document.visibilityState === "visible" && document.hasFocus()) return; // the toast is enough
  showSystem(n.team_name ? `Shoot Your Shot · ${n.team_name}` : "Shoot Your Shot", {
    body: n.message,
    tag: n.id,
    icon: "/icon-192.png",
    requireInteraction: n.severity === "critical",
  });
}

function beep(severity: string) {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const freqs = severity === "critical" ? [880, 660, 880] : severity === "warning" ? [660, 520] : [740];
    freqs.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 0.14);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.16);
      o.stop(ctx.currentTime + i * 0.16 + 0.15);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch {}
}

export interface AdminInitial {
  event: Ctx["event"];
  settings: EventSettings | null;
  notifications: Notification[];
}

export function AdminProvider({
  role,
  email,
  initial,
  children,
}: {
  role: AdminRole;
  email: string;
  /** Loaded by the server with the page, so the dashboard needs no start-up requests. */
  initial?: AdminInitial;
  children: React.ReactNode;
}) {
  const toast = useToast();
  const [event, setEvent] = useState<Ctx["event"]>(initial?.event ?? null);
  const [settings, setSettings] = useState<EventSettings | null>(initial?.settings ?? null);
  const [notifications, setNotifications] = useState<Notification[]>(initial?.notifications ?? []);
  const [tick, setTick] = useState(0);
  const [realtime, setRealtime] = useState<Ctx["realtime"]>("connecting");
  const [sound, setSoundState] = useState(true);
  const soundRef = useRef(true);
  const [desktop, setDesktop] = useState<Ctx["desktop"]>("default");
  useEffect(() => {
    setDesktop(typeof window !== "undefined" && "Notification" in window ? (window.Notification.permission as Ctx["desktop"]) : "unsupported");
  }, []);
  const enableDesktop = useCallback(async () => {
    if (!("Notification" in window)) return setDesktop("unsupported");
    const p = await window.Notification.requestPermission();
    setDesktop(p as Ctx["desktop"]);
    if (p === "granted") showSystem("Shoot Your Shot alerts are on", { body: "You'll get alerts here even when this tab is in the background.", icon: "/icon-192.png" });
  }, []);

  useEffect(() => {
    try {
      const v = localStorage.getItem("huntx:sound");
      if (v != null) {
        setSoundState(v === "1");
        soundRef.current = v === "1";
      }
    } catch {}
  }, []);
  const setSound = (v: boolean) => {
    setSoundState(v);
    soundRef.current = v;
    try {
      localStorage.setItem("huntx:sound", v ? "1" : "0");
    } catch {}
  };

  const refreshMeta = useCallback(async () => {
    // both at once (not one after the other)
    const [me, n] = await Promise.all([
      api<{ event: Ctx["event"]; settings: EventSettings | null }>("/api/admin/me"),
      api<{ notifications: Notification[] }>("/api/admin/notifications").catch(() => null),
    ]);
    setEvent(me.event);
    setSettings(me.settings);
    if (me.event && n) setNotifications(n.notifications);
    clearAdminCache();
  }, []);

  const hadInitial = useRef(Boolean(initial));
  useEffect(() => {
    if (hadInitial.current) return; // the server already sent it with the page
    refreshMeta().catch(() => {});
  }, [refreshMeta]);

  // Realtime alert stream (RLS: admins only)
  useEffect(() => {
    if (!event?.id) return;
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    loadBrowserSupabase().then((sb) => {
      if (cancelled) return;
      const bump = () => setTick((t) => t + 1);
      const ch = sb
        .channel(`admin-${event.id}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `event_id=eq.${event.id}` }, (p) => {
          const n = p.new as Notification;
          setNotifications((list) => [n, ...list].slice(0, 300));
          bump();
          if (PUSH_TYPES.has(n.type) || n.severity === "critical") systemNotify(n);
          if (n.severity === "warning" || n.severity === "critical" || n.type === "photo_submitted" || n.type === "finished" || n.type === "returned") {
            toast({ kind: n.severity === "critical" ? "error" : n.severity === "warning" ? "warning" : n.severity === "success" ? "success" : "info", title: n.message });
          }
          if (soundRef.current && settings?.sound_alerts !== false) beep(n.severity);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `event_id=eq.${event.id}` }, bump)
        .subscribe((s) => setRealtime(s === "SUBSCRIBED" ? "live" : s === "CHANNEL_ERROR" || s === "CLOSED" ? "off" : "connecting"));
      cleanup = () => {
        sb.removeChannel(ch);
      };
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [event?.id, toast, settings?.sound_alerts]);

  const markRead = useCallback(async (ids: string[] | "all") => {
    await api("/api/admin/notifications", { method: "PATCH", body: JSON.stringify(ids === "all" ? { all: true } : { ids }) });
    setNotifications((list) => list.map((n) => (ids === "all" || ids.includes(n.id) ? { ...n, read: true } : n)));
  }, []);

  const value: Ctx = {
    role,
    email,
    event,
    settings,
    notifications,
    unread: notifications.filter((n) => !n.read).length,
    tick,
    realtime,
    sound,
    setSound,
    desktop,
    enableDesktop,
    markRead,
    refreshMeta,
    can: (min) => RANK[role] >= RANK[min],
  };
  return <AdminCtx.Provider value={value}>{children}</AdminCtx.Provider>;
}

/**
 * Data already fetched by any admin page, kept for this browser tab.
 * Switching tabs shows the last copy instantly and refreshes it quietly.
 */
const dataCache = new Map<string, unknown>();
export function clearAdminCache() {
  dataCache.clear();
}

/**
 * Load admin data in the background before it's needed, so opening another
 * admin page (or a team) shows its data at once. Skips anything already
 * cached or loading; runs two requests at a time; errors are ignored.
 */
const warming = new Set<string>();
const warmQueue: string[] = [];
let warmRunning = 0;
export function warmAdmin(...urls: string[]) {
  for (const u of urls) {
    if (dataCache.has(u) || warming.has(u)) continue;
    warming.add(u);
    warmQueue.push(u);
  }
  while (warmRunning < 2 && warmQueue.length) {
    const u = warmQueue.shift()!;
    warmRunning++;
    api(u)
      .then((d) => {
        if (!dataCache.has(u)) dataCache.set(u, d);
      })
      .catch(() => {})
      .finally(() => {
        warming.delete(u);
        warmRunning--;
        warmAdmin();
      });
  }
}

/** Refetch at most this often when live changes stream in (50 teams can send several per second). */
const MIN_REFETCH_MS = 3000;

/** Fetch helper: instant cached data, background refresh, throttled refetch on realtime ticks. */
export function useAdminData<T>(url: string | null, deps: unknown[] = []) {
  const { tick } = useAdmin();
  const cached = url ? (dataCache.get(url) as T | undefined) : undefined;
  const [data, setDataState] = useState<T | null>(cached ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(cached === undefined);
  const urlRef = useRef(url);
  urlRef.current = url;
  const inflight = useRef(false);
  const lastRun = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setData: React.Dispatch<React.SetStateAction<T | null>> = useCallback(
    (v) => {
      setDataState((prev) => {
        const next = typeof v === "function" ? (v as (p: T | null) => T | null)(prev) : v;
        if (urlRef.current) dataCache.set(urlRef.current, next);
        return next;
      });
    },
    [],
  );

  const reload = useCallback(async () => {
    if (!url) return;
    lastRun.current = Date.now();
    inflight.current = true;
    try {
      const d = await api<T>(url);
      if (urlRef.current !== url) return; // the page moved on (filter changed)
      dataCache.set(url, d);
      setDataState(d);
      setError(null);
    } catch (e) {
      if (urlRef.current === url) setError((e as Error).message);
    } finally {
      inflight.current = false;
      if (urlRef.current === url) setLoading(false);
    }
  }, [url]);

  // url changed (or first mount): show cached copy at once, then refresh
  useEffect(() => {
    if (url) {
      const c = dataCache.get(url) as T | undefined;
      if (c !== undefined) {
        setDataState(c);
        setLoading(false);
      } else setLoading(true);
    }
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ...deps]);

  // realtime ticks: refresh at most once per MIN_REFETCH_MS, only while the tab is visible
  useEffect(() => {
    if (!tick) return;
    if (pending.current) return; // a refresh is already scheduled
    const wait = Math.max(400, MIN_REFETCH_MS - (Date.now() - lastRun.current));
    pending.current = setTimeout(function run() {
      if (document.visibilityState !== "visible" || inflight.current) {
        pending.current = setTimeout(run, 1500);
        return;
      }
      pending.current = null;
      reload();
    }, wait);
  }, [tick, reload]);
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
    },
    [reload],
  );

  return { data, error, loading, reload, setData };
}
