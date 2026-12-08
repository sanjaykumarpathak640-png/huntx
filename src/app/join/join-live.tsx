"use client";
import { usePublicEvent } from "@/hooks/use-public-event";
import type { PublicEvent } from "@/lib/server/public-event";
import { JoinForms } from "./join-forms";

/**
 * Join forms with event info. The page arrives ready-made (server data in
 * `initial`); the browser then keeps the info fresh from the CDN-cached API.
 */
export function JoinLive({ initial, query }: { initial: PublicEvent; query?: { tab?: string; code?: string; expired?: string } }) {
  const pub = usePublicEvent() ?? initial;
  return (
    <JoinForms
      query={query}
      registrationOpen={pub.event?.registration_open ?? false}
      closedReason={pub.event ? pub.event.registration_closed_reason : pub.configured ? "none" : null}
      eventName={pub.event?.name ?? null}
      configured={pub.configured}
    />
  );
}
