"use client";
import { useMemo } from "react";

/** A short burst of falling confetti (pure CSS, removes itself visually after ~3 s). */
export function Confetti({ count = 90 }: { count?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        dur: 2.2 + Math.random() * 1.6,
        size: 6 + Math.random() * 7,
        rot: Math.random() * 360,
        color: ["#f5c451", "#ffe08a", "#ff4d6d", "#39ff88", "#22d3ee", "#ffffff"][i % 6],
        round: i % 3 === 0,
      })),
    [count],
  );
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      <style>{`@keyframes cw-fall{0%{transform:translateY(-10vh) rotate(0deg);opacity:1}100%{transform:translateY(110vh) rotate(720deg);opacity:0}}`}</style>
      {bits.map((b, i) => (
        <span
          key={i}
          style={{
            position: "absolute",
            top: 0,
            left: `${b.left}%`,
            width: b.size,
            height: b.round ? b.size : b.size * 0.45,
            background: b.color,
            borderRadius: b.round ? "999px" : "2px",
            transform: `rotate(${b.rot}deg)`,
            animation: `cw-fall ${b.dur}s ${b.delay}s cubic-bezier(.2,.6,.4,1) forwards`,
            opacity: 0,
          }}
        />
      ))}
    </div>
  );
}
