import { getPublicEvent } from "@/lib/server/public-event";
import { JoinView } from "./join-view";

export const metadata = { title: "Join the hunt" };
export const dynamic = "force-dynamic";

/**
 * Rendered on the server with live event data and the link's ?tab= / ?code= /
 * ?expired=, so phones receive the finished form (no blank wait for scripts).
 */
export default async function JoinPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const query = { tab: one(searchParams.tab), code: one(searchParams.code), expired: one(searchParams.expired) };
  return <JoinView pub={await getPublicEvent()} query={query} />;
}
