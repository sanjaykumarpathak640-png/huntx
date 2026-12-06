"use client";
import { usePublicEvent } from "@/hooks/use-public-event";
import { JoinForms } from "./join-forms";

/** Static /join shell: event info comes from the CDN-cached public event API. */
export function JoinLive() {
  const pub = usePublicEvent();
  if (!pub) {
    return (
      <div aria-busy="true">
        <div className="h-3 w-24 animate-pulse rounded bg-white/10" />
        <div className="mt-3 h-8 w-64 animate-pulse rounded bg-white/10" />
        <div className="mt-6 h-11 animate-pulse rounded-xl bg-white/[0.06]" />
        <div className="glass mt-4 h-48 animate-pulse" />
      </div>
    );
  }
  return (
    <JoinForms
      registrationOpen={pub.event?.registration_open ?? false}
      closedReason={pub.event ? pub.event.registration_closed_reason : pub.configured ? "none" : null}
      eventName={pub.event?.name ?? null}
      configured={pub.configured}
    />
  );
}
