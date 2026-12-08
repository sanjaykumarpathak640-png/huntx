import Link from "next/link";
import { Logo } from "@/components/ui";
import { MapBackdrop } from "@/components/landing/backdrop";
import type { PublicEvent } from "@/lib/server/public-event";
import { JoinLive } from "./join-live";

export function JoinView({ pub, query }: { pub: PublicEvent; query?: { tab?: string; code?: string; expired?: string } }) {
  return (
    <main className="relative min-h-dvh">
      <MapBackdrop />
      <div className="relative mx-auto flex min-h-dvh max-w-md flex-col px-4 py-8">
        <Link href="/" className="mb-8 self-start">
          <Logo />
        </Link>
        <JoinLive initial={pub} query={query} />
        <p className="mt-auto pt-8 text-center text-xs text-slate-600">
          Organiser? <Link href="/admin/login" className="text-slate-400 underline-offset-2 hover:underline">Admin login</Link>
        </p>
      </div>
    </main>
  );
}
