"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Flame, Fingerprint, Languages, Lock } from "lucide-react";
import { useToast } from "@/components/toast";
import { api, cn } from "@/lib/utils";

interface Props {
  team: { name: string; team_uid: string };
  language: string;
  protection: { reveals_used: number; max_reveals: number; burned: boolean; burned_reason: string | null };
  revealSeconds: number;
  burnOnLeave: boolean;
  disabled?: boolean;
  /** called after the server changes the view count or burns the clue */
  onChanged: () => void;
}

interface Content {
  body: string;
  body_alt: string | null;
  image_url: string | null;
  expiresAt: number;
}

const REASON = {
  left_page: "You left the hunt page while the clue was open.",
  screenshot: "A screenshot shortcut was pressed while the clue was open.",
  copy: "Copying the clue was attempted.",
  limit: "All allowed views of this clue were used.",
} as Record<string, string>;

function isScreenshotKey(e: KeyboardEvent) {
  if (e.key === "PrintScreen" || e.code === "PrintScreen") return true;
  const k = e.key.toLowerCase();
  // macOS ⌘⇧3/4/5, Windows ⊞⇧S, Chrome devtools-ish captures
  return e.shiftKey && (e.metaKey || e.ctrlKey) && ["3", "4", "5", "s"].includes(k);
}

/**
 * Shows the clue only while the participant presses and holds, for a limited
 * number of timed views, under a moving team watermark. Leaving the page or
 * pressing a screenshot key while it is visible makes the clue vanish (server
 * side) and alerts the organisers. Nothing here can stop a second phone from
 * photographing the screen — the watermark makes such a photo traceable.
 */
export function ProtectedClue({ team, language, protection, revealSeconds, burnOnLeave, disabled, onChanged }: Props) {
  const toast = useToast();
  const [content, setContent] = useState<Content | null>(null);
  const [holding, setHolding] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showAlt, setShowAlt] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const burnedRef = useRef(false);
  const visible = Boolean(holding && content && now < content.expiresAt);
  const visibleRef = useRef(false);
  visibleRef.current = visible;

  const left = protection.max_reveals - protection.reveals_used;
  const sessionLeft = content ? Math.max(0, Math.ceil((content.expiresAt - now) / 1000)) : 0;

  // tick only while a view is open (watermark clock + countdown); idle otherwise
  useEffect(() => {
    if (!content) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [content]);

  // view window over → forget the clue text
  useEffect(() => {
    if (content && now >= content.expiresAt) {
      setContent(null);
      setHolding(false);
    }
  }, [content, now]);

  const burn = useCallback(
    async (reason: "left_page" | "screenshot" | "copy", beacon = false) => {
      setContent(null);
      setHolding(false);
      if (!burnOnLeave || burnedRef.current) return;
      burnedRef.current = true;
      const body = JSON.stringify({ action: "burn", reason });
      if (beacon && navigator.sendBeacon) {
        navigator.sendBeacon("/api/team/reveal", new Blob([body], { type: "application/json" }));
        return;
      }
      try {
        await api("/api/team/reveal", { method: "POST", body });
      } catch {
        /* best effort */
      }
      onChanged();
    },
    [burnOnLeave, onChanged],
  );

  // Leaving the page / screenshot keys while the clue is on screen
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden" && visibleRef.current) burn("left_page", true);
    };
    const onBlur = () => {
      if (visibleRef.current) burn("left_page");
    };
    const onKey = (e: KeyboardEvent) => {
      if (isScreenshotKey(e) && (visibleRef.current || content)) {
        e.preventDefault();
        burn("screenshot");
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      if (visibleRef.current) {
        e.preventDefault();
        burn("copy");
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onHidden);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    document.addEventListener("copy", onCopy);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onHidden);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      document.removeEventListener("copy", onCopy);
    };
  }, [burn, content]);

  useEffect(() => {
    burnedRef.current = protection.burned;
    if (protection.burned) setContent(null);
  }, [protection.burned]);

  async function startHold() {
    if (disabled || protection.burned) return;
    setHolding(true);
    if (content && Date.now() < content.expiresAt) return;
    if (loading) return;
    setLoading(true);
    try {
      const r = await api<{ body: string; body_alt: string | null; image_url: string | null; seconds: number }>("/api/team/reveal", {
        method: "POST",
        body: JSON.stringify({ action: "open" }),
      });
      setContent({ body: r.body, body_alt: r.body_alt, image_url: r.image_url, expiresAt: Date.now() + r.seconds * 1000 });
      onChanged();
    } catch (e) {
      setHolding(false);
      toast({ kind: "error", title: (e as Error).message });
      onChanged();
    } finally {
      setLoading(false);
    }
  }
  const endHold = () => setHolding(false);

  if (protection.burned) {
    return (
      <div className="mt-4 rounded-2xl border border-danger/40 bg-danger/10 p-5 text-center">
        <Flame className="mx-auto h-8 w-8 text-danger" />
        <p className="mt-2 font-display text-lg font-semibold text-white">This clue has vanished</p>
        <p className="mt-1 text-sm text-slate-300">{REASON[protection.burned_reason ?? ""] ?? "The clue is no longer available."}</p>
        <p className="mt-2 text-xs text-slate-400">The organisers have been notified. Ask them to restore it. You can still verify your location and capture if you know the spot.</p>
      </div>
    );
  }

  const stamp = `${team.name} · ${team.team_uid} · ${new Date(now).toLocaleTimeString("en-IN")}`;
  const text = showAlt && content?.body_alt ? content.body_alt : content?.body;

  return (
    <div
      className="mt-4 select-none"
      style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none" }}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="relative min-h-[150px] overflow-hidden rounded-2xl border border-white/10 bg-ink-900/80 p-4">
        {visible && content ? (
          <>
            <blockquote className="relative z-0 border-l-2 border-neon/60 pl-4 text-lg leading-relaxed text-slate-100">{text}</blockquote>
            {content.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={content.image_url} alt="Challenge image" draggable={false} className="pointer-events-none mt-3 max-h-64 w-full rounded-xl object-cover" />
            )}
            {/* traceable watermark over the clue */}
            <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              <div className="absolute -inset-1/2 flex rotate-[-24deg] flex-col justify-center gap-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <p key={i} className="whitespace-nowrap font-mono text-[11px] font-semibold tracking-widest text-white/[0.13]" style={{ marginLeft: `${(i % 3) * 60 - 60}px` }}>
                    {Array.from({ length: 4 }).map(() => stamp).join("   ·   ")}
                  </p>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="grid h-full min-h-[118px] place-items-center text-center">
            <div>
              <Lock className="mx-auto h-7 w-7 text-slate-600" />
              <p className="mt-2 text-sm text-slate-400">
                {content ? `Hold again to keep reading · ${sessionLeft}s left in this view` : "Clue hidden. Press and hold the button below to read it."}
              </p>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={disabled || loading || (left <= 0 && !content)}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          startHold();
        }}
        onPointerUp={endHold}
        onPointerCancel={endHold}
        onLostPointerCapture={endHold}
        onKeyDown={(e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) startHold();
        }}
        onKeyUp={endHold}
        style={{ touchAction: "none" }}
        className={cn(
          "mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition disabled:opacity-40",
          visible ? "border-neon/60 bg-neon/15 text-neon" : "border-cyan/40 bg-cyan/10 text-cyan active:scale-[0.99]",
        )}
      >
        {visible ? <Eye className="h-5 w-5" /> : <Fingerprint className="h-5 w-5" />}
        {loading ? "Opening…" : visible ? `Reading… ${sessionLeft}s` : content ? `Hold to read (${sessionLeft}s left)` : "Press & hold to view clue"}
      </button>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Views left: <b className={left <= 1 ? "text-danger" : "text-slate-300"}>{Math.max(0, left)}</b> of {protection.max_reveals} · each view lasts {revealSeconds}s
        </span>
        {content?.body_alt && (
          <button onClick={() => setShowAlt((s) => !s)} className="inline-flex items-center gap-1 text-cyan hover:underline">
            <Languages className="h-3.5 w-3.5" /> {showAlt ? "Original" : language === "hi" ? "English" : "हिंदी"}
          </button>
        )}
      </div>
      {burnOnLeave && (
        <p className="mt-1 text-[11px] text-amber/80">
          ⚠️ Leaving this page or taking a screenshot while the clue is open makes it vanish, and the organisers are alerted.
        </p>
      )}
    </div>
  );
}
