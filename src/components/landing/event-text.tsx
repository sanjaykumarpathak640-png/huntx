"use client";
import { usePublicEvent } from "@/hooks/use-public-event";

const DEFAULT_DESC =
  "Shoot Your Short turns the Bihta campus into a live game board. Cryptic clues, GPS-verified checkpoints and camera-only submissions — tracked in real time by the organisers.";

export function EventDescription() {
  const ev = usePublicEvent()?.event;
  return <>{ev?.description || DEFAULT_DESC}</>;
}

export function EventVenue() {
  const ev = usePublicEvent()?.event;
  return <>{ev?.venue ?? "Bihta Campus"}</>;
}

export function EventRules({ fallback }: { fallback: string[] }) {
  const ev = usePublicEvent()?.event;
  const rules = ev?.rules?.length ? ev.rules : fallback;
  return (
    <ul className="mt-6 space-y-3">
      {rules.map((r, i) => (
        <li key={i} className="flex gap-3 text-sm text-slate-300">
          <span className="mt-0.5 font-mono text-xs text-neon">{String(i + 1).padStart(2, "0")}</span>
          {r}
        </li>
      ))}
    </ul>
  );
}
