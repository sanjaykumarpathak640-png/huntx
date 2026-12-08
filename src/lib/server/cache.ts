/**
 * Short per-instance caches (current event, clue list, leaderboard) register
 * a reset here. Any organiser change (non-GET /api/admin/* call) clears them
 * on this server instance right away; other instances catch up within their
 * few-second TTLs.
 */
const resets = new Set<() => void>();

export function onAdminChange(fn: () => void) {
  resets.add(fn);
}

export function clearCaches() {
  resets.forEach((fn) => fn());
}
