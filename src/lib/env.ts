/**
 * The HuntX production Supabase project. Its URL and anon key are PUBLIC by
 * design (every browser receives them; Row Level Security protects the data),
 * so they can live in the code as a safety net: if the deployment's
 * NEXT_PUBLIC_SUPABASE_ANON_KEY was pasted wrong (truncated, extra spaces, or
 * the key of another project), the site keeps working instead of every login
 * failing with "Invalid API key". The service-role key is never in the code.
 */
const HUNTX_PROJECT = {
  url: "https://jdxuzebrrklpouonhxsi.supabase.co",
  anonKey:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpkeHV6ZWJycmtscG91b25oeHNpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3MTMxODksImV4cCI6MjExMTI4OTE4OX0.ucvemTxxhzECpo0SQeq8E2zyY7sh0BtVI-n3kz_D-s0",
};

function projectRef(url: string) {
  return /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(url.trim())?.[1] ?? null;
}

/** true when `key` is an anon/publishable key that can work with the project at `url`. */
function keyMatches(url: string, key: string) {
  const k = key.trim();
  if (k.startsWith("sb_publishable_")) return k.length > 20;
  const parts = k.split(".");
  if (parts.length !== 3 || !/^[\w-]+$/.test(parts.join(""))) return false;
  try {
    const json = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return json.role === "anon" && json.ref === projectRef(url);
  } catch {
    return false;
  }
}

function resolveSupabase() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  if (url && key && keyMatches(url, key)) return { url, key };
  if (!url || projectRef(url) === projectRef(HUNTX_PROJECT.url)) return { url: HUNTX_PROJECT.url, key: HUNTX_PROJECT.anonKey };
  return { url, key }; // another project: trust its settings as given
}

const supabase = resolveSupabase();

// Public env values (inlined at build time by Next.js — must be referenced literally).
export const publicEnv = {
  supabaseUrl: supabase.url,
  supabaseAnonKey: supabase.key,
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
};

export function isSupabaseConfigured(): boolean {
  const { supabaseUrl, supabaseAnonKey } = publicEnv;
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes("YOUR-PROJECT-REF") &&
      !supabaseAnonKey.startsWith("your-"),
  );
}

// Placeholders let the app build & render a "setup required" state without credentials.
export const PLACEHOLDER_URL = "https://placeholder.supabase.co";
export const PLACEHOLDER_KEY = "placeholder-anon-key";
