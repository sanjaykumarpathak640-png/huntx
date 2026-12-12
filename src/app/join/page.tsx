import { Suspense } from "react";
import { JoinView } from "./join-view";

export const metadata = { title: "Join the hunt" };

/**
 * Static page served straight from the CDN (fast even when 100 phones open
 * the link together). Event info comes from the CDN-cached /api/public/event
 * and the link's ?tab= / ?code= / ?expired= are read in the browser.
 */
export default function JoinPage() {
  return (
    <Suspense>
      <JoinView />
    </Suspense>
  );
}
