/** Cultural Winner Rewards header mark. */
export function RewardsBrand({ small = false }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/cultural-logo-72.webp"
        alt="Cultural Section, IIT Patna"
        width={small ? 36 : 44}
        height={small ? 36 : 44}
        className="rounded-full ring-2 ring-gold/40"
      />
      <div className="leading-tight">
        <p className={small ? "font-display text-base font-bold text-white" : "font-display text-lg font-bold text-white"}>
          Cultural <span className="text-gold">Winner Rewards</span>
        </p>
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">Cultural Section · IIT Patna</p>
      </div>
    </div>
  );
}
