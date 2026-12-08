import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured, publicEnv } from "@/lib/env";
import { hasSessionCookie, needsRefresh, readSessionCookie } from "@/lib/session-cookie";

/**
 * Gate for protected pages.
 * - No session cookie → straight to the login page (no network call).
 * - Valid, fresh token → pass through (no network call; the page and every
 *   API route still validate the session server-side).
 * - Token expired or about to expire (phone was asleep for an hour) →
 *   refresh it HERE, because only middleware/route handlers can write the
 *   rotated cookies. Server pages can't, and refreshing without saving would
 *   burn the refresh token and log the team out.
 */
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const needsAuth = path.startsWith("/hunt") || (path.startsWith("/admin") && path !== "/admin/login" && path !== "/admin/reset");
  // /join with ?tab= / ?code= / ?expired= → per-request page with the right tab
  // (plain /join stays a ready-made page on the CDN).
  if (path === "/join") {
    const q = req.nextUrl.searchParams;
    if (q.has("tab") || q.has("code") || q.has("expired")) {
      const to = req.nextUrl.clone();
      to.pathname = "/join/q";
      return NextResponse.rewrite(to);
    }
    return NextResponse.next();
  }

  const all = req.cookies.getAll();

  if (!hasSessionCookie(all)) {
    if (!needsAuth || isApi) return NextResponse.next();
    const to = req.nextUrl.clone();
    to.pathname = path.startsWith("/admin") ? "/admin/login" : "/join";
    to.search = "";
    return NextResponse.redirect(to);
  }

  if (!needsRefresh(readSessionCookie(all)) || !isSupabaseConfigured()) return NextResponse.next();

  let res = NextResponse.next({ request: req });
  const sb = createServerClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  try {
    // refreshes the expired token and writes the new cookies; never hold the page > 5 s
    await Promise.race([sb.auth.getUser(), new Promise((r) => setTimeout(r, 5000))]);
  } catch {
    /* network hiccup: let the page/route decide */
  }
  return res;
}

export const config = {
  // Pages that need a session, plus the team/admin APIs (so a long-idle phone's
  // first API call also gets a refreshed, saved session).
  matcher: ["/join", "/hunt/:path*", "/admin/:path*", "/api/team/:path*", "/api/admin/:path*"],
};
