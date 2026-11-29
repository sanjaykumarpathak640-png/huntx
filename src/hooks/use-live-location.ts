"use client";
import { useEffect, useRef, useState } from "react";

export type LiveStatus = "off" | "starting" | "on" | "denied" | "unavailable";

/**
 * Streams the device position to the organisers while `enabled`:
 * watchPosition keeps GPS warm, and the newest fix is sent every
 * `intervalSeconds` (and right away when the team moved > 25 m).
 * Reports once to the server if the permission is refused.
 */
export function useLiveLocation({
  enabled,
  intervalSeconds,
  suspend,
}: {
  enabled: boolean;
  intervalSeconds: number;
  suspend: (ms?: number) => void;
}) {
  const [status, setStatus] = useState<LiveStatus>("off");
  const last = useRef<GeolocationPosition | null>(null);
  const sentAt = useRef(0);
  const sentPos = useRef<{ lat: number; lng: number } | null>(null);
  const deniedSent = useRef(false);

  useEffect(() => {
    if (!enabled) {
      setStatus("off");
      return;
    }
    if (!("geolocation" in navigator)) {
      setStatus("unavailable");
      return;
    }
    setStatus("starting");
    suspend(15000); // the permission prompt blurs the page on phones

    const post = (body: unknown) =>
      fetch("/api/team/live-location", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,
      }).catch(() => {});

    const send = (force = false) => {
      const p = last.current;
      if (!p) return;
      const now = Date.now();
      const moved = sentPos.current
        ? Math.hypot((p.coords.latitude - sentPos.current.lat) * 111_000, (p.coords.longitude - sentPos.current.lng) * 100_000)
        : Infinity;
      if (!force && now - sentAt.current < intervalSeconds * 1000 && moved < 25) return;
      if (now - sentAt.current < 5000) return; // never more than one fix per 5 s
      sentAt.current = now;
      sentPos.current = { lat: p.coords.latitude, lng: p.coords.longitude };
      post({
        kind: "fix",
        lat: p.coords.latitude,
        lng: p.coords.longitude,
        accuracy: Math.min(100000, p.coords.accuracy ?? 9999),
        speed: p.coords.speed != null && p.coords.speed >= 0 ? p.coords.speed : null,
        heading: p.coords.heading != null && p.coords.heading >= 0 ? p.coords.heading : null,
      });
    };

    const watch = navigator.geolocation.watchPosition(
      (p) => {
        last.current = p;
        setStatus("on");
        send();
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus("denied");
          if (!deniedSent.current) {
            deniedSent.current = true;
            post({ kind: "denied", reason: "permission denied" });
          }
        } else if (!last.current) setStatus("unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
    );
    const timer = setInterval(() => send(true), intervalSeconds * 1000);
    const onVisible = () => document.visibilityState === "visible" && send(true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, intervalSeconds, suspend]);

  return status;
}
