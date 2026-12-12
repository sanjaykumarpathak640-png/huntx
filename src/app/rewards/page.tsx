import { WinnerApp } from "./winner-app";

// The winner page itself has no server data: it loads instantly from the CDN.
export default function RewardsHome() {
  return <WinnerApp />;
}
