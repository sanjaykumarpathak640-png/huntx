"use client";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Loads the browser Supabase client (≈40 KB gzipped) only when it is needed —
 * for live updates or a video upload — instead of before the first screen.
 */
export function loadBrowserSupabase(): Promise<SupabaseClient> {
  return import("./client").then((m) => m.getBrowserSupabase());
}
