import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast gate for protected pages: only checks that a Supabase session cookie
 * exists (no network call). The real check — a validated session and the
 * admin/team role — happens server-side in each page and every API route.
 * API routes are not matched here, so they skip this hop entirely.
 * Session tokens are refreshed by the browser Supabase client and by
 * route handlers, which can write cookies.
 */
export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const needsAuth = path.startsWith("/hunt") || (path.startsWith("/admin") && path !== "/admin/login" && path !== "/admin/reset");
  if (!needsAuth) return NextResponse.next();
  const hasSession = req.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (hasSession) return NextResponse.next();
  const to = req.nextUrl.clone();
  to.pathname = path.startsWith("/admin") ? "/admin/login" : "/join";
  to.search = "";
  return NextResponse.redirect(to);
}

export const config = {
  matcher: ["/hunt/:path*", "/admin/:path*"],
};
