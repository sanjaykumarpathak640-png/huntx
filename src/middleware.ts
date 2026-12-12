import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import { hasSessionCookie, needsRefresh, readSessionCookie } from "@/lib/session-cookie";
import { isRewardsHost } from "@/lib/rewards-host";

/**
 * 1. Cultural Winner Rewards lives in the same app under /rewards. On its own
 *    address (cultural-winner-rewards…) every page path is served from
 *    /rewards, so that site shows only the rewards pages.
 * 2. Gate for protected pages:
 *    - No session cookie → straight to the login page (no network call).
 *    - Valid, fresh token → pass through (pages and API routes still validate
 *      the session server-side).
 *    - Token expired or about to expire (phone asleep for an hour) → refresh it
 *      HERE, because only middleware/route handlers can save the rotated
 *      cookies; refreshing elsewhere would burn the token and log people out.
 */
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const rewardsSite = isRewardsHost(req.headers.get("host"));

  // Which page this really is (after the rewards-site mapping).
  let page = path;
  if (rewardsSite && !isApi && !path.startsWith("/rewards")) page = path === "/" ? "/rewards" : `/rewards${path}`;

  const needsAuth = rewardsSite
    ? page.startsWith("/rewards/admin") && page !== "/rewards/admin/login"
    : path.startsWith("/hunt") || (path.startsWith("/admin") && path !== "/admin/login" && path !== "/admin/reset");
  const sessionPath = needsAuth || page.startsWith("/rewards/admin") || isApi;
  const all = req.cookies.getAll();

  const pass = () => {
    if (page === path) return NextResponse.next({ request: req });
    const to = req.nextUrl.clone();
    to.pathname = page;
    return NextResponse.rewrite(to, { request: req });
  };

  if (!hasSessionCookie(all)) {
    if (!needsAuth || isApi) return pass();
    const to = req.nextUrl.clone();
    to.pathname = rewardsSite ? "/admin/login" : path.startsWith("/admin") ? "/admin/login" : "/join";
    to.search = "";
    return NextResponse.redirect(to);
  }

  if (!sessionPath || !needsRefresh(readSessionCookie(all)) || !isSupabaseConfigured()) return pass();

  const fresh: { name: string; value: string; options?: object }[] = [];
  const sb = createServerClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        fresh.push(...list);
      },
    },
  });
  try {
    // refreshes the expired token and writes the new cookies; never hold the page > 5 s
    await Promise.race([sb.auth.getUser(), new Promise((r) => setTimeout(r, 5000))]);
  } catch {
    /* network hiccup: let the page/route decide */
  }
  const res = pass();
  fresh.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
  return res;
}

export const config = {
  // Everything except Next's own files and static assets (the rewards site
  // needs its page paths mapped; the checks above are cheap and offline).
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:png|jpg|jpeg|webp|svg|ico|gif|txt|xml|webmanifest|js|css|map)$).*)"],
};
