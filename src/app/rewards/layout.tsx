import type { Metadata } from "next";

const TITLE = "Cultural Winner Rewards – Cultural Section, IIT Patna";
const DESC = "Winners of the Cultural Section, IIT Patna: enter your name and mobile number to open your reward voucher.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESC,
  applicationName: "Cultural Winner Rewards",
  openGraph: {
    title: TITLE,
    description: DESC,
    siteName: "Cultural Winner Rewards",
    images: [{ url: "/rewards-og.jpg", width: 1200, height: 630, alt: "Cultural Winner Rewards – Cultural Section, IIT Patna" }],
    type: "website",
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC, images: ["/rewards-og.jpg"] },
  appleWebApp: { capable: true, title: "Winner Rewards", statusBarStyle: "black-translucent" },
};

export default function RewardsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-[radial-gradient(ellipse_at_top,rgba(245,196,81,0.14),transparent_60%),radial-gradient(ellipse_at_bottom,rgba(184,20,60,0.12),transparent_55%)]">
      {children}
    </div>
  );
}
