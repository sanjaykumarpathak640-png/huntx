import { getPublicEventCached } from "@/lib/server/public-event";
import { JoinView } from "./join-view";

export const metadata = { title: "Join the hunt" };
// Plain /join: built on the server at most every 30 s and served from the CDN,
// so phones get the full form instantly. Links with ?tab= / ?code= are sent
// to /join/q by the middleware (rendered per request with the right tab).
export const revalidate = 30;

export default async function JoinPage() {
  return <JoinView pub={await getPublicEventCached()} />;
}
