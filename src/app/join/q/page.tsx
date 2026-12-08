import { getPublicEvent } from "@/lib/server/public-event";
import { JoinView } from "../join-view";

export const metadata = { title: "Join the hunt" };
export const dynamic = "force-dynamic";

/** /join?tab=…&code=…&expired=… (the middleware rewrites those links here). */
export default async function JoinWithQuery({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const query = { tab: one(searchParams.tab), code: one(searchParams.code), expired: one(searchParams.expired) };
  return <JoinView pub={await getPublicEvent()} query={query} />;
}
