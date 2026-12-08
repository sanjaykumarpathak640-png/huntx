import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Where the phone-made preview of a photo is stored. */
export const thumbPath = (path: string) => `${path}.thumb.jpg`;

/**
 * Signed URLs for private files, reused while they have >15 min left.
 * A fresh signed URL is a different URL, so making new ones on every refresh
 * made the browser download every photo again. Reusing them lets the
 * organiser's browser cache the images. Missing files map to null.
 */
const TTL_S = 60 * 60;
const REUSE_MS = 15 * 60 * 1000;
const cache = new Map<string, { url: string | null; until: number }>();

export async function signedUrls(db: SupabaseClient, bucket: string, paths: string[]): Promise<Map<string, string | null>> {
  const now = Date.now();
  const out = new Map<string, string | null>();
  const need: string[] = [];
  for (const p of new Set(paths)) {
    const hit = cache.get(`${bucket}/${p}`);
    if (hit && hit.until - now > REUSE_MS) out.set(p, hit.url);
    else need.push(p);
  }
  if (need.length) {
    const { data } = await db.storage.from(bucket).createSignedUrls(need, TTL_S);
    const until = now + TTL_S * 1000;
    const got = new Map((data ?? []).map((d) => [d.path ?? "", d.error ? null : d.signedUrl]));
    for (const p of need) {
      const url = got.get(p) ?? null;
      out.set(p, url);
      // remember misses (no thumbnail) only briefly, in case the upload lands late
      cache.set(`${bucket}/${p}`, { url, until: url ? until : now + REUSE_MS + 60_000 });
    }
    if (cache.size > 20000) {
      cache.forEach((v, k) => v.until < now && cache.delete(k));
    }
  }
  return out;
}
