/** Shown the moment a team taps "Go to hunt", while their clue loads. */
export default function Loading() {
  return (
    <div className="mx-auto min-h-dvh max-w-md animate-pulse px-4 py-5" aria-busy="true" aria-label="Loading your mission">
      <div className="flex items-center justify-between">
        <div className="h-8 w-36 rounded-lg bg-white/10" />
        <div className="h-8 w-20 rounded-lg bg-white/5" />
      </div>
      <div className="mt-6 h-24 rounded-2xl bg-white/[0.06]" />
      <div className="mt-4 space-y-3 rounded-2xl border border-white/5 bg-white/[0.03] p-5">
        <div className="h-4 w-1/3 rounded bg-white/10" />
        <div className="h-5 w-full rounded bg-white/5" />
        <div className="h-5 w-5/6 rounded bg-white/5" />
        <div className="h-5 w-2/3 rounded bg-white/5" />
      </div>
      <div className="mt-4 h-14 rounded-2xl bg-neon/15" />
    </div>
  );
}
