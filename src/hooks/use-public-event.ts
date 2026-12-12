"use client";
import { useEffect, useState } from "react";
import type { PublicEvent } from "@/lib/server/public-event";

/**
 * Public event info (name, times, phase, team count…) for static pages.
 * One shared request per page view, served by Vercel's CDN (5 s cache),
 * refreshed every 20 s while the page is open.
 */
let cache: PublicEvent | null = null;
let inflight: Promise<PublicEvent | null> | null = null;
let failures = 0;
const listeners = new Set<(e: PublicEvent) => void>();

function fetchEvent() {
  if (!inflight) {
    inflight = fetch("/api/public/event")
      .then((r) => r.json() as Promise<PublicEvent>)
      .then((d) => {
        cache = d;
        failures = 0;
        listeners.forEach((l) => l(d));
        return d;
      })
      .catch(() => {
        // retry quickly a few times so a page never stays on its placeholder
        if (++failures <= 5) setTimeout(fetchEvent, 1500 * failures);
        return null;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

// start the request as soon as this code loads, before React draws the page
if (typeof window !== "undefined") fetchEvent();

export function usePublicEvent(): PublicEvent | null {
  const [data, setData] = useState<PublicEvent | null>(cache);
  useEffect(() => {
    listeners.add(setData);
    if (!cache) fetchEvent();
    else setData(cache);
    const id = setInterval(() => document.visibilityState === "visible" && fetchEvent(), 20000);
    return () => {
      listeners.delete(setData);
      clearInterval(id);
    };
  }, []);
  return data;
}
