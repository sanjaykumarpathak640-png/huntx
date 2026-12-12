"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Gold foil over `children`. The winner rubs it off with a finger or mouse;
 * once about 45% is cleared the foil fades away and onDone fires.
 * onStart fires on the first touch (used to fetch the reward meanwhile).
 */
export function ScratchCard({
  children,
  onStart,
  onDone,
  onProgress,
  label = "Scratch here",
  revealNow = false,
}: {
  children: React.ReactNode;
  onStart?: () => void;
  onDone?: () => void;
  /** 0..1, how much of the foil is gone */
  onProgress?: (p: number) => void;
  label?: string;
  /** set true to clear the foil without scratching (e.g. a "reveal" button) */
  revealNow?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cleared, setCleared] = useState(false);
  const started = useRef(false);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const moves = useRef(0);

  useEffect(() => {
    if (revealNow && !cleared) {
      setCleared(true);
      onDone?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealNow]);

  // paint the foil
  useEffect(() => {
    const c = canvas.current;
    const w = wrap.current;
    if (!c || !w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = w.getBoundingClientRect();
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    const grad = g.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, "#b8860b");
    grad.addColorStop(0.35, "#f5c451");
    grad.addColorStop(0.5, "#fff1b8");
    grad.addColorStop(0.65, "#f5c451");
    grad.addColorStop(1, "#a8740a");
    g.fillStyle = grad;
    g.fillRect(0, 0, width, height);
    // sparkle dots
    for (let i = 0; i < Math.round((width * height) / 260); i++) {
      g.fillStyle = `rgba(255,255,255,${0.08 + Math.random() * 0.25})`;
      g.beginPath();
      g.arc(Math.random() * width, Math.random() * height, Math.random() * 1.6 + 0.3, 0, Math.PI * 2);
      g.fill();
    }
    // diagonal sheen lines
    g.strokeStyle = "rgba(255,255,255,0.10)";
    g.lineWidth = 6;
    for (let x = -height; x < width; x += 28) {
      g.beginPath();
      g.moveTo(x, height);
      g.lineTo(x + height, 0);
      g.stroke();
    }
    g.fillStyle = "rgba(90,55,0,0.85)";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `800 ${Math.max(16, Math.min(26, width / 12))}px "Space Grotesk Variable", system-ui, sans-serif`;
    g.fillText(`✦ ${label.toUpperCase()} ✦`, width / 2, height / 2 - 8);
    g.font = `600 ${Math.max(11, Math.min(14, width / 26))}px "Manrope Variable", system-ui, sans-serif`;
    g.fillText("Rub with your finger to reveal your reward", width / 2, height / 2 + 18);
  }, [label]);

  const progress = useCallback(() => {
    const c = canvas.current;
    if (!c) return 0;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let clear = 0;
    let total = 0;
    const step = 4 * 24; // sample every 24th pixel
    for (let i = 3; i < data.length; i += step) {
      total++;
      if (data[i] < 40) clear++;
    }
    return total ? clear / total : 0;
  }, []);

  const scratchAt = (clientX: number, clientY: number) => {
    const c = canvas.current;
    if (!c || cleared) return;
    const r = c.getBoundingClientRect();
    const x = clientX - r.left;
    const y = clientY - r.top;
    const g = c.getContext("2d")!;
    g.globalCompositeOperation = "destination-out";
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = Math.max(36, r.width / 9);
    g.beginPath();
    const from = last.current ?? { x, y };
    g.moveTo(from.x, from.y);
    g.lineTo(x + 0.01, y + 0.01);
    g.stroke();
    last.current = { x, y };
    if (++moves.current % 8 === 0) {
      const p = progress();
      onProgress?.(p);
      // a light tick on phones that support it, like real foil
      if (moves.current % 24 === 0) navigator.vibrate?.(8);
      if (p > 0.45) {
        setCleared(true);
        navigator.vibrate?.([30, 40, 60]);
        onDone?.();
      }
    }
  };

  const down = (e: React.PointerEvent) => {
    if (cleared) return;
    drawing.current = true;
    last.current = null;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    if (!started.current) {
      started.current = true;
      onStart?.();
    }
    scratchAt(e.clientX, e.clientY);
  };
  const move = (e: React.PointerEvent) => {
    if (drawing.current) scratchAt(e.clientX, e.clientY);
  };
  const up = () => {
    drawing.current = false;
    last.current = null;
    if (!cleared && progress() > 0.45) {
      setCleared(true);
      onDone?.();
    }
  };

  return (
    <div ref={wrap} className="relative overflow-hidden rounded-2xl">
      {children}
      <canvas
        ref={canvas}
        aria-label={`${label}: rub to reveal your reward`}
        role="img"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
        className={`absolute inset-0 h-full w-full cursor-pointer touch-none select-none transition-opacity duration-700 ${cleared ? "pointer-events-none opacity-0" : "opacity-100"}`}
      />
    </div>
  );
}
