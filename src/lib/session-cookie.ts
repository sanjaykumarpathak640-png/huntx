/**
 * Reads the Supabase session cookie written by @supabase/ssr without a network
 * call. The cookie may be split into chunks (name.0, name.1, …) and is either
 * raw JSON or "base64-" + base64url(JSON).
 *
 * Only used to decide WHEN a refresh is needed and as a cache key. Nothing
 * here is trusted as proof of identity: the server still validates the token
 * with Supabase Auth (see getSessionUser).
 */
type CookieLike = { name: string; value: string };

export interface SessionCookie {
  access_token: string;
  expires_at?: number; // seconds since epoch
}

function b64urlDecode(s: string) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
  // atob gives a "binary string"; decode it as UTF-8
  const bin = atob(b64 + pad);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function hasSessionCookie(all: CookieLike[]) {
  return all.some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
}

export function readSessionCookie(all: CookieLike[]): SessionCookie | null {
  const auth = all.filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name));
  if (!auth.length) return null;
  const base = auth[0].name.replace(/\.\d+$/, "");
  const whole = auth.find((c) => c.name === base);
  let raw = whole?.value;
  if (!raw) {
    const parts = auth
      .filter((c) => c.name.startsWith(base + "."))
      .map((c) => ({ i: Number(c.name.slice(base.length + 1)), v: c.value }))
      .sort((a, b) => a.i - b.i);
    // chunks must be contiguous from 0
    if (!parts.length || parts.some((p, i) => p.i !== i)) return null;
    raw = parts.map((p) => p.v).join("");
  }
  try {
    const text = raw.startsWith("base64-") ? b64urlDecode(raw.slice(7)) : raw;
    const s = JSON.parse(text);
    if (!s || typeof s.access_token !== "string") return null;
    return { access_token: s.access_token, expires_at: typeof s.expires_at === "number" ? s.expires_at : undefined };
  } catch {
    return null;
  }
}

/** True when the access token is missing an expiry or expires within `marginS`. */
export function needsRefresh(s: SessionCookie | null, marginS = 90) {
  if (!s) return true;
  if (!s.expires_at) return true;
  return s.expires_at - Date.now() / 1000 < marginS;
}
