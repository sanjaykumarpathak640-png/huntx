"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { isRewardsHost } from "@/lib/rewards-host";
import { Logo } from "@/components/ui";
import { RewardsBrand } from "@/components/rewards/brand";

/**
 * "Page not found", in the look of whichever site was opened.
 * Reads the address in the browser: reading it on the server (headers())
 * would make EVERY page of the app dynamic and switch off the CDN cache.
 */
export default function NotFound() {
  const [rewards, setRewards] = useState(false);
  useEffect(() => setRewards(isRewardsHost(window.location.host)), []);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 px-4 text-center">
      {rewards ? <RewardsBrand /> : <Logo />}
      <div>
        <p className="font-display text-5xl font-bold text-white">404</p>
        <p className="mt-2 text-sm text-slate-400">This page doesn&apos;t exist.</p>
      </div>
      <Link
        href="/"
        className={
          rewards
            ? "rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-ink-950 hover:bg-gold-soft"
            : "rounded-xl bg-neon px-5 py-2.5 text-sm font-bold text-ink-950 hover:bg-neon-glow"
        }
      >
        {rewards ? "Open my reward" : "Go to the home page"}
      </Link>
    </main>
  );
}
