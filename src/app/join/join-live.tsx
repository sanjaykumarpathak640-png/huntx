"use client";
import { useSearchParams } from "next/navigation";
import { usePublicEvent } from "@/hooks/use-public-event";
import { JoinForms } from "./join-forms";

/**
 * Join forms with live event info from the CDN-cached API. A light
 * placeholder shows for the moment before the info arrives.
 */
export function JoinLive() {
  const params = useSearchParams();
  const query = {
    tab: params.get("tab") ?? undefined,
    code: params.get("code") ?? undefined,
    expired: params.get("expired") ?? undefined,
  };
  const pub = usePublicEvent();
  if (!pub) return <JoinSkeleton />;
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

function JoinSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="animate-pulse">
      <div className="h-8 w-2/3 rounded-lg bg-white/10" />
      <div className="mt-3 h-4 w-1/2 rounded bg-white/5" />
      <div className="mt-8 h-11 rounded-xl bg-white/5" />
      <div className="mt-5 space-y-3 rounded-2xl border border-white/5 bg-white/[0.03] p-5">
        <div className="h-4 w-1/3 rounded bg-white/10" />
        <div className="h-11 rounded-xl bg-white/5" />
        <div className="h-11 rounded-xl bg-white/5" />
        <div className="h-11 rounded-xl bg-neon/20" />
      </div>
    </div>
  );
}
