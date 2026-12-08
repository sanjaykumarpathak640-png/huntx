"use client";
import { useEffect, useState } from "react";

/**
 * True while the page is on screen. Turns false only after the page has been
 * hidden for `graceMs` (a quick app switch doesn't count), so a phone lying
 * in a pocket releases its live connection, and gets it back on unlock.
 */
export function usePageVisible(graceMs = 30_000) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const on = () => {
      if (t) clearTimeout(t);
      t = null;
      if (document.visibilityState === "visible") setVisible(true);
      else t = setTimeout(() => setVisible(false), graceMs);
    };
    on();
    document.addEventListener("visibilitychange", on);
    return () => {
      if (t) clearTimeout(t);
      document.removeEventListener("visibilitychange", on);
    };
  }, [graceMs]);
  return visible;
}
