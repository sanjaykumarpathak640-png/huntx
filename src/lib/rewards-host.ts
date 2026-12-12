/**
 * Cultural Winner Rewards is served on its own address(es). Any host whose
 * name starts with "cultural-winner-rewards" (e.g. cultural-winner-rewards.vercel.app)
 * shows the rewards site; set NEXT_PUBLIC_REWARDS_HOST to use another one.
 */
export function isRewardsHost(host: string | null | undefined) {
  if (!host) return false;
  const h = host.toLowerCase().split(":")[0];
  const custom = process.env.NEXT_PUBLIC_REWARDS_HOST?.toLowerCase();
  return h.startsWith("cultural-winner-rewards") || (!!custom && h === custom);
}

/** Path prefix for rewards links: "" on the rewards address, "/rewards" elsewhere. */
export function rewardsBase(host: string | null | undefined) {
  return isRewardsHost(host) ? "" : "/rewards";
}
