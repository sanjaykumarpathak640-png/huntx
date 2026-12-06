import { json } from "@/lib/server/http";
import { getPublicEvent } from "@/lib/server/public-event";

export const dynamic = "force-dynamic";

export async function GET() {
  // Same answer for everyone: let Vercel's CDN serve it for a few seconds.
  return json(await getPublicEvent(), 200, { "cache-control": "public, max-age=0, s-maxage=5, stale-while-revalidate=30" });
}
