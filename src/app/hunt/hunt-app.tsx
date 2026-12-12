"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BookOpen, Camera, CheckCircle2, Clock, Expand, Flag, Hourglass, Languages, Lightbulb, LogOut, MapPin, Megaphone, Pause, Radio, RotateCcw, Shield, Trophy, Users, Video, WifiOff, X, Timer, Download } from "lucide-react";
import { Badge, Button, Card, CardHeader, Logo, Modal, Spinner, Stat, Switch, statusTone } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ProgressTrack } from "@/components/hunt/progress-track";
import { VerifyPanel } from "@/components/hunt/verify-panel";
import type { CapturePosition } from "@/components/hunt/camera-capture";
import { TeamDashboard } from "@/components/hunt/team-dashboard";
import { useLiveLocation } from "@/hooks/use-live-location";
import { requiredKinds } from "@/lib/media";
import { useServerNow } from "@/hooks/use-server-clock";
import { useAntiCheat } from "@/hooks/use-anticheat";
import { usePageVisible } from "@/hooks/use-page-visible";
import { saveToPhone } from "@/lib/save-media";
import { getPosition, useOnline } from "@/hooks/use-online";
import { loadBrowserSupabase } from "@/lib/supabase/lazy";
import dynamic from "next/dynamic";

// Loaded after the first screen: the camera only when it's used, the protected
// clue viewer only when the organisers turned protection on.
const CameraCapture = dynamic(() => import("@/components/hunt/camera-capture").then((m) => m.CameraCapture), { ssr: false });
const ProtectedClue = dynamic(() => import("@/components/hunt/protected-clue").then((m) => m.ProtectedClue), { ssr: false });
import { api, cn, fmtTime, formatDays, formatDuration, timeAgo, humanDuration } from "@/lib/utils";
import type { MediaKind, TeamState } from "@/lib/types";

const DIFF_TONE = { easy: "neon", medium: "cyan", hard: "amber", insane: "danger" } as const;

export function HuntApp({ initialState = null }: { initialState?: TeamState | null }) {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const [state, setState] = useState<TeamState | null>(initialState);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rt, setRt] = useState<"connecting" | "live" | "off">("connecting");
  const [warning, setWarning] = useState<{ count: number; threshold: number; locked?: boolean } | null>(null);
  const [camera, setCamera] = useState<{ id: string; number: number; title: string; verified: boolean; kind: MediaKind } | null>(null);
  /** the photo/video just uploaded, so the team can still save it to their phone */
  const [lastShot, setLastShot] = useState<{ blob: Blob; kind: "photo" | "video"; number: number } | null>(null);
  const [position, setPosition] = useState<CapturePosition | null>(null);
  const [showAlt, setShowAlt] = useState(false);
  const [hintConfirm, setHintConfirm] = useState(false);
  const [hintBusy, setHintBusy] = useState(false);
  const [dismissedAnn, setDismissedAnn] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const loadingRef = useRef(false);
  const lastLoadAt = useRef(Date.now());
  const warnedRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      lastLoadAt.current = Date.now();
      const s = await api<TeamState>("/api/team/state");
      setState(s);
      setLoadError(null);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) router.replace("/join");
      else if (err.status === 410) {
        // code from an earlier event: sign out and register again
        await api("/api/auth/logout", { method: "POST" }).catch(() => {});
        router.replace("/join?tab=register&expired=1");
      }
      else setLoadError(err.message);
    } finally {
      loadingRef.current = false;
    }
  }, [router]);

  /** Use the state an action already returned; fall back to a reload. */
  const applyState = useCallback(
    (s?: TeamState) => {
      if (s) {
        setState(s);
        setLoadError(null);
      } else load();
    },
    [load],
  );

  // initial load (skipped when the server already sent the state with the page)
  const hadInitial = useRef(Boolean(initialState));
  useEffect(() => {
    if (hadInitial.current) {
      hadInitial.current = false;
      return;
    }
    load();
  }, [load]);

  // realtime: own team rows + announcements (RLS-scoped)
  // Only phones that are actually on screen hold a live connection (Supabase
  // free plan: 200 at once), so 50 teams × several phones stay under the limit.
  const teamId = state?.team.id;
  const eventId = state?.event.id;
  const onScreen = usePageVisible(30_000);
  useEffect(() => {
    if (!teamId || !eventId || !onScreen) {
      setRt("off");
      return;
    }
    let t: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let cleanup: (() => void) | null = null;
    const bump = () => {
      if (t) clearTimeout(t);
      t = setTimeout(load, 400);
    };
    loadBrowserSupabase().then((sb) => {
      if (cancelled) return;
      const ch = sb
        .channel(`team-${teamId}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `id=eq.${teamId}` }, bump)
        .on("postgres_changes", { event: "*", schema: "public", table: "team_progress", filter: `team_id=eq.${teamId}` }, bump)
        .on("postgres_changes", { event: "*", schema: "public", table: "photo_submissions", filter: `team_id=eq.${teamId}` }, bump)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "announcements", filter: `event_id=eq.${eventId}` }, (p) => {
          const a = p.new as { message: string; severity: string };
          toast({ kind: a.severity === "critical" ? "error" : a.severity === "warning" ? "warning" : "info", title: "📣 Organisers", body: a.message });
          bump();
        })
        .subscribe((status) => setRt(status === "SUBSCRIBED" ? "live" : status === "CLOSED" || status === "CHANNEL_ERROR" ? "off" : "connecting"));
      cleanup = () => {
        sb.removeChannel(ch);
      };
    });
    return () => {
      cancelled = true;
      if (t) clearTimeout(t);
      cleanup?.();
    };
  }, [teamId, eventId, load, toast, onScreen]);

  // Warm up the camera code while the phone is idle, so "Capture" opens instantly.
  useEffect(() => {
    const warm = () => {
      import("@/components/hunt/camera-capture");
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const id = ric ? ric(warm) : window.setTimeout(warm, 2500);
    return () => {
      if (!ric) clearTimeout(id);
    };
  }, []);

  // Coming back to the app (unlock, switch back): catch up at once.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoadAt.current > 5000) load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [load]);

  // Polling is only a fallback: slow when realtime is connected, and paused while the page is hidden.
  useEffect(() => {
    const every = rt === "live" ? 45_000 : 15_000;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, every);
    return () => clearInterval(id);
  }, [rt, load]);

  // The page re-renders every 5 s; the big countdowns tick every second on their own
  // (see <Ticking>), so phones don't redraw the whole page each second.
  const now = useServerNow(5000, state?.serverNow);
  const phase = useMemo(() => {
    if (!state) return null;
    const p = state.event.phase;
    if (p === "upcoming" && now >= Date.parse(state.event.start_at)) return "live";
    if (p === "live" && now >= Date.parse(state.event.end_at)) return "ended";
    return p;
  }, [state, now]);

  // phase boundary → refresh from server (unlock first clue, close submissions)
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (lastPhase.current && phase && lastPhase.current !== phase) load();
    lastPhase.current = phase;
  }, [phase, load]);

  const huntActive = phase === "live" && state?.team.status === "active";
  const { suspend } = useAntiCheat({
    enabled: Boolean(state?.config.anticheat_enabled && huntActive),
    fullscreenMode: Boolean(state?.config.fullscreen_mode),
    onWarning: (r) => {
      setWarning({ count: r.warning_count, threshold: r.threshold, locked: r.locked });
      setState((s) => (s ? { ...s, team: { ...s.team, warning_count: r.warning_count } } : s));
    },
  });

  // fullscreen tracking
  useEffect(() => {
    const f = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  // live location for the organisers' campus map (agreed at registration)
  const liveStatus = useLiveLocation({
    enabled: Boolean(state?.config.live_tracking && huntActive),
    intervalSeconds: state?.config.live_interval_seconds ?? 15,
    suspend,
  });

  // optional periodic location sharing (only with consent + organiser enabled, when live tracking is off)
  const sharing = Boolean(!state?.config.live_tracking && state?.config.periodic_updates && state?.team.location_sharing && huntActive);
  const interval = state?.config.periodic_interval_seconds ?? 120;
  useEffect(() => {
    if (!sharing) return;
    const ping = async () => {
      try {
        const p = await getPosition(15000);
        await api("/api/team/location", {
          method: "POST",
          body: JSON.stringify({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        });
      } catch {
        /* ignore */
      }
    };
    suspend(15000);
    ping();
    const id = setInterval(ping, interval * 1000);
    return () => clearInterval(id);
  }, [sharing, interval, suspend]);

  // time warnings
  const eventRemaining = state
    ? phase === "live"
      ? Date.parse(state.event.end_at) - now
      : phase === "paused"
        ? state.event.remaining_ms
        : phase === "upcoming"
          ? Date.parse(state.event.start_at) - now
          : 0
    : 0;
  const clueRemaining = state?.current?.deadline_at && phase === "live" ? Date.parse(state.current.deadline_at) - now : null;
  const activeClueId = state?.current?.clue.id;
  useEffect(() => {
    if (phase !== "live") return;
    const marks: [string, boolean, string][] = [
      ["ev10", eventRemaining < 10 * 60_000 && eventRemaining > 9 * 60_000, "10 minutes left in the hunt!"],
      ["ev2", eventRemaining < 2 * 60_000 && eventRemaining > 60_000, "2 minutes left in the hunt!"],
      [`cl5-${activeClueId}`, clueRemaining != null && clueRemaining < 5 * 60_000 && clueRemaining > 4 * 60_000, "5 minutes left for this clue."],
      [`cl1-${activeClueId}`, clueRemaining != null && clueRemaining < 60_000 && clueRemaining > 0, "1 minute left for this clue!"],
    ];
    for (const [k, cond, msg] of marks) {
      if (cond && !warnedRef.current.has(k)) {
        warnedRef.current.add(k);
        toast({ kind: "warning", title: "⏳ Time running low", body: msg });
      }
    }
  }, [eventRemaining, clueRemaining, phase, activeClueId, toast]);

  useEffect(() => {
    if (clueRemaining != null && clueRemaining <= 0 && clueRemaining > -6000) load();
  }, [clueRemaining, load]);

  async function revealHint() {
    setHintBusy(true);
    try {
      await api("/api/team/hint", { method: "POST" });
      setHintConfirm(false);
      await load();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setHintBusy(false);
    }
  }

  async function toggleSharing(v: boolean) {
    try {
      if (v) {
        suspend(20000);
        await getPosition(15000); // ask permission upfront
      }
      await api("/api/team/location", { method: "PATCH", body: JSON.stringify({ location_sharing: v }) });
      load();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    }
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/");
    router.refresh();
  }

  function enterFullscreen() {
    document.documentElement.requestFullscreen?.().catch(() => toast({ kind: "warning", title: "Fullscreen not supported on this browser" }));
  }

  if (!state) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="text-center">
          <Spinner className="mx-auto h-8 w-8" />
          <p className="mt-3 text-sm text-slate-500">{loadError ?? "Loading your mission…"}</p>
          {loadError && (
            <Button className="mt-4" onClick={load}>
              Retry
            </Button>
          )}
        </div>
      </div>
    );
  }

  const { team, current, config, stats } = state;
  const latestAnn = state.announcements[0];
  const showAnn = latestAnn && latestAnn.id !== dismissedAnn && Date.now() - Date.parse(latestAnn.created_at) < 60 * 60_000;
  const lowTime = phase === "live" && eventRemaining < 10 * 60_000;
  const captureBlocked = (k: MediaKind) =>
    !current ||
    !huntActive ||
    team.submissions_locked ||
    (config.require_gps_before_photo && !current.location_verified) ||
    Boolean(current.media[k] && ["pending", "approved", "flagged"].includes(current.media[k]!.status));
  const kinds = current ? requiredKinds(current.clue) : [];

  return (
    <div className="min-h-dvh pb-16">
      {/* top bar */}
      <header className="sticky top-0 z-40 border-b border-white/5 bg-ink-950/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Link href="/">
            <Logo className="text-base" compact />
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-medium uppercase tracking-wider",
                !online ? "border-danger/40 text-danger" : rt === "live" ? "border-neon/30 text-neon" : "border-amber/30 text-amber",
              )}
              title="Connection status"
            >
              {!online ? <WifiOff className="h-3 w-3" /> : <Radio className="h-3 w-3" />}
              {!online ? "Offline" : rt === "live" ? "Live" : "Sync"}
            </span>
            {config.fullscreen_mode && !isFullscreen && (
              <Button size="sm" variant="ghost" onClick={enterFullscreen} aria-label="Enter fullscreen">
                <Expand className="h-4 w-4" />
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={logout} aria-label="Log out">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {!online && (
        <div className="bg-danger/15 px-4 py-2 text-center text-xs text-danger">You are offline. Timers keep running — reconnect to verify or submit.</div>
      )}

      {config.live_tracking && huntActive && (
        <div
          className={cn(
            "flex items-center justify-center gap-1.5 px-4 py-1.5 text-center text-[11px]",
            liveStatus === "on" ? "bg-neon/10 text-neon" : liveStatus === "denied" || liveStatus === "unavailable" ? "bg-danger/15 text-danger" : "bg-amber/10 text-amber",
          )}
        >
          <MapPin className="h-3 w-3" />
          {liveStatus === "on"
            ? "Live location is shared with the organisers while the hunt is live."
            : liveStatus === "denied"
              ? "Location is blocked — allow location for this site. The organisers have been alerted."
              : liveStatus === "unavailable"
                ? "Can't read your location — turn on GPS."
                : "Starting live location…"}
        </div>
      )}

      <main className="mx-auto max-w-5xl space-y-3 px-3 pt-3 sm:space-y-4 sm:px-4 sm:pt-4">
        {showAnn && (
          <div
            className={cn(
              "flex items-start gap-3 rounded-2xl border p-4",
              latestAnn.severity === "critical" ? "border-danger/50 bg-danger/15 text-danger" : latestAnn.severity === "warning" ? "border-amber/40 bg-amber/10 text-amber" : "border-cyan/30 bg-cyan/10 text-cyan",
            )}
          >
            <Megaphone className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-semibold">{latestAnn.message}</p>
              <p className="mt-0.5 text-[11px] opacity-70">{timeAgo(latestAnn.created_at, now)}</p>
            </div>
            <button onClick={() => setDismissedAnn(latestAnn.id)} aria-label="Dismiss">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {config.fullscreen_mode && !isFullscreen && huntActive && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-cyan/30 bg-cyan/5 p-3 text-sm text-cyan">
            <span>Fullscreen hunt mode is required. Exiting fullscreen is recorded.</span>
            <Button size="sm" variant="cyan" onClick={enterFullscreen}>
              <Expand className="h-4 w-4" /> Enter
            </Button>
          </div>
        )}

        {/* identity + event timer — side by side on phones so the clue is visible sooner */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1.1fr] lg:gap-4">
          <Card className="relative overflow-hidden p-3 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="hud-label">Team</p>
                <h1 className="mt-1 truncate font-display text-lg font-bold text-white sm:text-2xl">{team.name}</h1>
                <p className="mt-1 truncate font-mono text-[11px] text-slate-500 sm:text-xs">
                  <span className="hidden sm:inline">{team.team_uid} · </span>code <span className="text-cyan">{team.join_code}</span>
                </p>
              </div>
              <Badge tone={statusTone[team.status]} dot className="hidden sm:inline-flex">
                {team.status}
              </Badge>
            </div>
            <p className="mt-3 hidden items-center gap-1.5 text-xs text-slate-500 sm:flex">
              <Users className="h-3.5 w-3.5" /> {team.members.join(", ")}
            </p>
            {team.flagged && <p className="mt-2 text-xs text-amber">⚠️ Your team is under organiser review.</p>}
            {team.submissions_locked && <p className="mt-2 text-xs text-danger">🔒 Submissions are locked. Contact an organiser.</p>}
          </Card>

          <Card className={cn("relative overflow-hidden p-3 sm:p-5", lowTime && "border-danger/40")}>
            <div className="flex items-center justify-between">
              <p className="hud-label">
                {phase === "upcoming" ? "Starts in" : phase === "paused" ? "Paused" : phase === "ended" ? "Hunt over" : <><span className="sm:hidden">Time left</span><span className="hidden sm:inline">Event time remaining</span></>}
              </p>
              <Badge tone={statusTone[phase ?? "draft"]} dot className="hidden sm:inline-flex">
                {phase}
              </Badge>
            </div>
            <p className={cn("mt-1 font-mono text-[26px] font-bold tabular-nums tracking-tight sm:mt-2 sm:text-5xl", lowTime ? "text-danger" : phase === "paused" ? "text-amber" : "text-white")}>
              {phase === "ended" ? (
                "00:00:00"
              ) : phase === "live" ? (
                <Ticking render={(n) => formatDays(Math.max(0, Date.parse(state.event.end_at) - n))} />
              ) : phase === "upcoming" ? (
                <Ticking render={(n) => formatDays(Math.max(0, Date.parse(state.event.start_at) - n))} />
              ) : (
                formatDays(eventRemaining)
              )}
            </p>
            <p className="mt-1 hidden text-xs text-slate-500 sm:block">
              {state.event.name} · ends {new Date(state.event.end_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} (server time)
            </p>
          </Card>
        </section>

        {!config.one_photo_mode && (
        <section className="grid grid-cols-4 gap-2 sm:gap-3">
          <Stat compact label="Rank" value={stats.rank ? `#${stats.rank}` : "—"} sub={`of ${stats.teams} teams`} icon={<Trophy className="h-4 w-4" />} accent="text-amber" />
          <Stat compact label="Score" value={stats.score} sub="points" accent="text-neon" />
          <Stat compact label="Clues" value={`${stats.completed}/${stats.total_clues}`} sub={`${Math.max(0, stats.total_clues - stats.completed)} remaining`} />
          <Stat
            compact
            label="Alerts"
            value={`${team.warning_count}/${config.warning_threshold}`}
            sub="tab-switch"
            icon={<Shield className="h-4 w-4" />}
            accent={team.warning_count >= config.warning_threshold ? "text-danger" : team.warning_count > 0 ? "text-amber" : "text-slate-100"}
          />
        </section>
        )}

        {(!config.one_photo_mode || state.track.length > 1) && <ProgressTrack track={state.track} finished={state.finished} />}

        {/* MAIN STATE */}
        {lastShot && config.one_photo_mode && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-neon/25 bg-neon/5 px-4 py-3">
            <p className="text-sm text-slate-200">
              <CheckCircle2 className="mr-1.5 inline h-4 w-4 text-neon" />
              Clue {lastShot.number} {lastShot.kind} uploaded
            </p>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  suspend(60000); // the share sheet / download is not leaving the hunt
                  const ok = await saveToPhone(lastShot.blob, `shoot-your-shot-${lastShot.number}`);
                  if (ok) toast({ kind: "success", title: "Saved to your phone", body: "Check Gallery / Photos (or Downloads)." });
                }}
              >
                <Download className="h-4 w-4" /> Save to phone
              </Button>
              <button onClick={() => setLastShot(null)} className="rounded-lg p-1.5 text-slate-500 hover:text-white" aria-label="Dismiss">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {state.finished && config.one_photo_mode ? (
          <Card className="border-neon/30 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-neon" />
            <h2 className="mt-3 font-display text-2xl font-bold text-white">
              {state.track.length > 1 ? `All ${state.track.length} photos submitted` : "Photo submitted"} — your game is complete!
            </h2>
            {state.timing?.started_at && state.timing.submitted_at && (
              <p className="mt-3 font-mono text-lg text-neon">
                {state.track.length > 1 ? "Total time" : "Your time"}: {humanDuration(Date.parse(state.timing.submitted_at) - Date.parse(state.timing.started_at))}
              </p>
            )}
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
              {state.track.length > 1 ? "The organisers have received all your photos." : "The organisers have received your photo."} Thanks for playing! You can close this page.
            </p>
          </Card>
        ) : state.finished ? (
          <Card className="text-center">
            <Flag className="mx-auto h-10 w-10 text-amber" />
            <h2 className="mt-3 font-display text-2xl font-bold text-white">You crossed the finish line!</h2>
            <Link href="/hunt/finish" className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-neon px-5 font-semibold text-ink-950">
              View results
            </Link>
          </Card>
        ) : team.status === "pending" ? (
          <Card className="border-amber/40 text-center">
            <Hourglass className="mx-auto h-10 w-10 text-amber" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">Waiting for organiser approval</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
              Your team is registered. The organisers have been notified — the hunt opens for your team as soon as they approve it. This page updates by itself.
            </p>
            <p className="mt-3 text-xs text-slate-500">
              Share your team code <span className="font-mono text-cyan">{team.join_code}</span> with your teammates meanwhile.
            </p>
          </Card>
        ) : team.status === "disqualified" ? (
          <Card className="border-danger/40 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-danger" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">Your team has been disqualified</h2>
            <p className="mt-1 text-sm text-slate-400">Please contact the organisers.</p>
          </Card>
        ) : team.status === "disabled" ? (
          <Card className="text-center">
            <h2 className="font-display text-xl font-bold text-white">Team disabled</h2>
            <p className="mt-1 text-sm text-slate-400">The organisers have disabled this team account.</p>
          </Card>
        ) : state.waiting_for_clue && (phase === "live" || phase === "upcoming" || phase === "draft") ? (
          <Card className="border-cyan/30 text-center">
            <Hourglass className="mx-auto h-10 w-10 text-cyan" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">Your clue is on its way</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
              The organisers are setting your team&apos;s clue. It appears here by itself, along with your timer — keep this page open.
            </p>
          </Card>
        ) : phase === "upcoming" || phase === "draft" ? (
          <Card className="text-center">
            <Hourglass className="mx-auto h-10 w-10 text-cyan" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">Standby, explorer</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
              You&apos;re approved! Your first problem unlocks automatically on {new Date(state.event.start_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. Charge your phone and turn on location.
            </p>
          </Card>
        ) : phase === "paused" ? (
          <Card className="border-amber/40 text-center">
            <Pause className="mx-auto h-10 w-10 text-amber" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">Hunt paused</h2>
            <p className="mt-1 text-sm text-slate-400">Timers are frozen. Wait for the organisers to resume.</p>
          </Card>
        ) : phase === "ended" ? (
          <Card className="text-center">
            <Flag className="mx-auto h-10 w-10 text-slate-400" />
            <h2 className="mt-3 font-display text-xl font-bold text-white">The hunt has ended</h2>
            <p className="mt-1 text-sm text-slate-400">Submissions are closed. Check the leaderboard for results.</p>
            <Link href="/leaderboard" className="mt-4 inline-flex text-sm text-cyan hover:underline">
              Open leaderboard →
            </Link>
          </Card>
        ) : current ? (
          <section className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
            {/* clue */}
            <Card className="relative overflow-hidden border-cyan/20">
              <div className="pointer-events-none absolute -right-10 -top-10 font-mono text-[140px] font-bold leading-none text-white/[0.03]">
                {String(current.clue.number).padStart(2, "0")}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="cyan">
                  {config.one_photo_mode
                    ? state.track.length > 1
                      ? `Clue ${current.clue.number} of ${state.track.length}`
                      : "Your clue"
                    : `Clue ${current.clue.number}`}
                </Badge>
                {!config.one_photo_mode && (
                  <>
                    <Badge tone={DIFF_TONE[current.clue.difficulty as keyof typeof DIFF_TONE] ?? "slate"}>{current.clue.difficulty}</Badge>
                    <Badge tone="slate">{current.clue.points} pts</Badge>
                  </>
                )}
              </div>
              <h2 className="mt-3 font-display text-2xl font-bold text-white">{current.clue.title}</h2>
              {current.clue.protected && current.protection ? (
                <ProtectedClue
                  team={{ name: team.name, team_uid: team.team_uid }}
                  language={current.clue.language}
                  protection={current.protection}
                  revealSeconds={config.protection.reveal_seconds}
                  burnOnLeave={config.protection.burn_on_leave}
                  disabled={!huntActive || !online}
                  onChanged={load}
                />
              ) : (
                <>
              <blockquote className="mt-4 border-l-2 border-neon/60 pl-4 text-lg leading-relaxed text-slate-200">
                {showAlt && current.clue.body_alt ? current.clue.body_alt : current.clue.body}
              </blockquote>
              {current.clue.image_url && (
                <a href={current.clue.image_url} target="_blank" rel="noreferrer" className="mt-4 block overflow-hidden rounded-xl border border-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={current.clue.image_url} alt="Challenge image" className="max-h-72 w-full object-cover" />
                </a>
              )}
              {current.clue.body_alt && (
                <button onClick={() => setShowAlt((s) => !s)} className="mt-3 inline-flex items-center gap-1.5 text-xs text-cyan hover:underline">
                  <Languages className="h-3.5 w-3.5" /> {showAlt ? "Show original" : current.clue.language === "hi" ? "Show English" : "हिंदी में देखें"}
                </button>
              )}
                </>
              )}

              {config.one_photo_mode && state.timing?.started_at && (
                <Ticking
                  render={(n) => (
                    <div className="mt-5 flex items-center justify-between rounded-xl border border-neon/30 bg-neon/5 px-4 py-3">
                      <span className="flex items-center gap-2 text-xs text-slate-300">
                        <Timer className="h-4 w-4 text-neon" /> {state.track.length > 1 ? "Total time" : "Your time"}
                      </span>
                      <span className="font-mono text-2xl font-bold tabular-nums text-neon">
                        {formatDuration(
                          (state.timing?.submitted_at ? Date.parse(state.timing.submitted_at) : n) - Date.parse(state.timing!.started_at!),
                          { hours: true },
                        )}
                      </span>
                    </div>
                  )}
                />
              )}

              {current.deadline_at && phase === "live" && (
                <Ticking
                  render={(n) => {
                    const cr = Date.parse(current.deadline_at!) - n;
                    return (
                      <div
                        className={cn(
                          "mt-5 flex items-center justify-between rounded-xl border px-4 py-3",
                          cr <= 0 ? "border-danger/40 bg-danger/10" : cr < 5 * 60_000 ? "border-amber/40 bg-amber/10" : "border-white/10 bg-white/[0.03]",
                        )}
                      >
                        <span className="flex items-center gap-2 text-xs text-slate-400">
                          <Clock className="h-4 w-4" /> Clue timer
                        </span>
                        <span
                          className={cn(
                            "font-mono text-2xl font-bold tabular-nums",
                            cr <= 0 ? "text-danger" : cr < 60_000 ? "text-danger" : cr < 5 * 60_000 ? "text-amber" : "text-white",
                          )}
                        >
                          {cr <= 0 ? "LATE" : formatDuration(cr)}
                        </span>
                      </div>
                    );
                  }}
                />
              )}

              {!(config.one_photo_mode && !current.clue.has_hint) && (
              <div className="mt-5 border-t border-white/5 pt-4">
                {current.clue.hint ? (
                  <div className="rounded-xl border border-amber/30 bg-amber/5 p-3 text-sm text-amber">
                    <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                      <Lightbulb className="h-3.5 w-3.5" /> Hint
                    </p>
                    <p className="mt-1 text-slate-200">{current.clue.hint}</p>
                  </div>
                ) : current.clue.has_hint ? (
                  <Button variant="ghost" size="sm" onClick={() => setHintConfirm(true)}>
                    <Lightbulb className="h-4 w-4 text-amber" /> Use hint (−{current.clue.hint_penalty} pts)
                  </Button>
                ) : (
                  <p className="text-xs text-slate-600">No hint for this clue.</p>
                )}
              </div>
              )}
            </Card>

            {/* mission steps */}
            <div className="space-y-4">
              {!config.one_photo_mode && (
              <Card>
                <CardHeader title="1 · Verify location" subtitle="Reach the spot, then tap verify." icon={<CheckCircle2 className="h-4 w-4" />} />
                <VerifyPanel
                  current={current}
                  maxAccuracy={config.max_accuracy_m}
                  disabled={!huntActive || !online}
                  suspendAntiCheat={suspend}
                  onPosition={setPosition}
                  onDone={applyState}
                />
              </Card>
              )}

              {config.one_photo_mode ? (
                <Card className="border-neon/20">
                  <CardHeader
                    title="Send your photo or video"
                    subtitle={`Shoot it live with the in-app camera — a photo, or a short video (max ${config.max_video_seconds}s). Only ONE upload for this clue: ${
                      current.clue.number >= state.track.length ? "it's the last one, so sending it ends your game." : `sending it opens clue ${current.clue.number + 1}.`
                    }`}
                    icon={<Camera className="h-4 w-4" />}
                  />
                  {(() => {
                    const sent = (["photo", "video"] as const).map((k) => current.media[k]).find((m) => m && ["pending", "approved", "flagged"].includes(m.status));
                    const retake = (["photo", "video"] as const).find((k) => current.media[k]?.status === "retake_requested");
                    const blocked = !huntActive || team.submissions_locked || !online || (Boolean(sent) && !retake);
                    const open = (kind: MediaKind) =>
                      setCamera({ id: current.clue.id, number: current.clue.number, title: current.clue.title, verified: true, kind });
                    return (
                      <div className="grid gap-2">
                        {retake && current.media[retake]?.comment && (
                          <p className="text-xs text-slate-400">Organiser: “{current.media[retake]!.comment}”</p>
                        )}
                        <Button variant="primary" size="lg" className="w-full" disabled={blocked} onClick={() => open("photo")}>
                          <Camera className="h-5 w-5" /> {retake ? "Retake photo" : "Take photo"}
                        </Button>
                        <Button variant="outline" size="lg" className="w-full" disabled={blocked} onClick={() => open("video")}>
                          <Video className="h-5 w-5" /> Record short video
                        </Button>
                        {sent && !retake && <p className="text-center text-xs text-neon">Uploaded ✓</p>}
                      </div>
                    );
                  })()}
                </Card>
              ) : (
              <>
              {kinds.map((k, i) => {
                const sub = current.media[k];
                const isVid = k === "video";
                return (
                  <Card key={k}>
                    <CardHeader
                      title={config.one_photo_mode ? (isVid ? "Record your video" : "Take your photo") : `${i + 2} · ${isVid ? "Record video" : "Capture photo"}`}
                      subtitle={
                        config.one_photo_mode
                          ? "Shoot it live with the in-app camera. You can upload only ONE — sending it ends your game."
                          : config.require_gps_before_photo
                          ? "Unlocks after GPS verification."
                          : isVid
                            ? `Record live with the in-app camera (max ${config.max_video_seconds}s).`
                            : "Shoot it live with the in-app camera."
                      }
                      icon={isVid ? <Video className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                    />
                    {sub && (
                      <div className="mb-3 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm">
                        <span className="text-slate-400">Last {k} · {timeAgo(sub.created_at, now)}</span>
                        <Badge tone={statusTone[sub.status]}>{sub.status.replace("_", " ")}</Badge>
                      </div>
                    )}
                    {sub?.comment && <p className="mb-3 text-xs text-slate-400">Organiser: “{sub.comment}”</p>}
                    <Button
                      variant="primary"
                      size="lg"
                      className="w-full"
                      disabled={captureBlocked(k) || !online}
                      onClick={() =>
                        setCamera({ id: current.clue.id, number: current.clue.number, title: current.clue.title, verified: current.location_verified, kind: k })
                      }
                    >
                      {isVid ? <Video className="h-5 w-5" /> : <Camera className="h-5 w-5" />}
                      {sub?.status === "retake_requested" || sub?.status === "rejected" ? (isVid ? "Record again" : "Retake photo") : isVid ? "Record video" : "Open camera"}
                    </Button>
                    {config.require_gps_before_photo && !current.location_verified && <p className="mt-2 text-center text-xs text-slate-500">Verify your location first.</p>}
                  </Card>
                );
              })}

              </>
              )}

              {current.awaiting === "approval" && (
                <Card className="border-violet-400/30 text-sm text-violet-200">⏳ Waiting for organiser approval to unlock the next clue.</Card>
              )}
              {current.awaiting === "organiser" && (
                <Card className="border-violet-400/30 text-sm text-violet-200">🔐 The organisers will unlock the next clue for you.</Card>
              )}
            </div>
          </section>
        ) : (
          <Card className="text-center">
            <Spinner className="mx-auto" />
            <p className="mt-2 text-sm text-slate-400">Preparing your next clue…</p>
          </Card>
        )}

        {team.status !== "disqualified" && !config.one_photo_mode && <TeamDashboard state={state} phase={phase} />}

        {/* retakes */}
        {state.retakes.length > 0 && huntActive && (
          <Card className="border-violet-400/30">
            <CardHeader title="Retakes requested" subtitle="The organisers asked for another photo." icon={<RotateCcw className="h-4 w-4" />} />
            <div className="space-y-2">
              {state.retakes.map((r) => (
                <div key={r.clue_id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 p-3">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-200">
                      Clue {r.number} · {r.title} <span className="text-xs text-slate-500">({r.media_kind})</span>
                    </p>
                    {r.comment && <p className="truncate text-xs text-slate-500">“{r.comment}”</p>}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setCamera({ id: r.clue_id, number: r.number, title: r.title, verified: true, kind: r.media_kind })}
                    disabled={team.submissions_locked}
                  >
                    {r.media_kind === "video" ? <Video className="h-4 w-4" /> : <Camera className="h-4 w-4" />} Retake
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}

        <section className="grid gap-4 lg:grid-cols-2">
          {!config.one_photo_mode && (
          <Card>
            <CardHeader title="Submission history" icon={<Camera className="h-4 w-4" />} />
            {state.history.length === 0 ? (
              <p className="text-sm text-slate-500">No submissions yet.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {state.history.map((h, i) => (
                  <li key={i} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-slate-300">
                      {h.media_kind === "video" ? "🎥" : "📸"} Clue {h.clue_number} · <span className="text-slate-500">{h.title}</span>
                      {h.is_late && <span className="ml-1 text-xs text-amber">(late)</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="hidden text-xs text-slate-600 sm:inline">{fmtTime(h.created_at)}</span>
                      <Badge tone={statusTone[h.status]}>{h.status.replace("_", " ")}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          )}
          <Card className={config.one_photo_mode ? "lg:col-span-2" : undefined}>
            <CardHeader title="Rules & privacy" icon={<BookOpen className="h-4 w-4" />} />
            <ul className="space-y-2 text-sm text-slate-400">
              {(state.event.rules.length ? state.event.rules : ["Follow organiser instructions at all times."]).map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-xs text-neon">{String(i + 1).padStart(2, "0")}</span>
                  {r}
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs text-slate-500">
              The organisers are alerted when you leave this page (tab switch / focus loss{config.fullscreen_mode ? " / fullscreen exit" : ""}).{" "}
              {config.live_tracking
                ? "Your live location is shared with the organisers while the hunt is live."
                : config.one_photo_mode
                  ? "Your location is not used."
                  : `Location is read only when you tap Verify${config.periodic_updates ? " or if your team enables sharing below" : ""}.`}{" "}
              The camera and microphone run only on the capture screen.
              {config.protection.enabled && " Clues open only while you press and hold, for a limited number of views."}
            </div>
            {config.periodic_updates && !config.live_tracking && (
              <div className="mt-4">
                <Switch
                  checked={team.location_sharing}
                  onChange={toggleSharing}
                  label="Share live location with organisers"
                  description={`Sends your position every ${Math.round(interval / 60)} min while the hunt is live. Turn off any time.`}
                />
              </div>
            )}
          </Card>
        </section>
      </main>

      {/* modals */}
      {camera && (
        <CameraCapture
          open
          onClose={() => setCamera(null)}
          clue={camera}
          verified={camera.verified}
          position={position}
          allowGallery={config.allow_gallery_upload}
          maxSizeMb={config.max_size_mb}
          kind={camera.kind}
          maxVideoSeconds={config.max_video_seconds}
          maxVideoMb={config.max_video_mb}
          suspendAntiCheat={suspend}
          onSubmitted={(s, media) => {
            applyState(s);
            if (media && config.one_photo_mode) setLastShot({ ...media, number: camera.number });
          }}
          finalShot={config.one_photo_mode && camera.number >= state.track.length}
          opensNext={config.one_photo_mode && camera.number < state.track.length}
        />
      )}

      <Modal
        open={Boolean(warning)}
        onClose={() => setWarning(null)}
        title="⚠️ Fair-play warning"
        footer={
          <Button variant="primary" onClick={() => setWarning(null)}>
            Back to the hunt
          </Button>
        }
      >
        {warning && (
          <div className="space-y-3">
            <p className="text-lg font-semibold text-amber">
              ⚠️ Warning {warning.count}/{warning.threshold}: Leaving the active hunt screen has been recorded.
            </p>
            <p className="text-sm text-slate-400">
              The organisers can see this event. Repeated warnings may cost points and flag your team for review.
              {warning.locked && " Your submissions have been locked — contact an organiser."}
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={hintConfirm}
        onClose={() => setHintConfirm(false)}
        title="Use the hint?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setHintConfirm(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={revealHint} loading={hintBusy}>
              Reveal hint
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-300">
          Revealing the hint costs <b className="text-amber">{current?.clue.hint_penalty ?? 0} points</b>. This can&apos;t be undone.
        </p>
      </Modal>
    </div>
  );
}

/** Re-renders only itself every second (for countdowns). */
function Ticking({ render }: { render: (now: number) => React.ReactNode }) {
  const now = useServerNow(1000);
  return <>{render(now)}</>;
}
