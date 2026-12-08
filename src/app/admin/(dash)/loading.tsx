/** Shown instantly while the next admin page loads (the sidebar stays put). */
export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-white/10" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-white/[0.06]" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-2xl bg-white/[0.05]" />
    </div>
  );
}
