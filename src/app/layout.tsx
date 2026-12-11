import type { Metadata, Viewport } from "next";
// Fonts are served from this site (no render-blocking request to Google Fonts,
// and phones only download the character ranges a page actually uses).
import "@fontsource-variable/manrope";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { ToastProvider } from "@/components/toast";
import { publicEnv } from "@/lib/env";

// Never serve database reads from the Next.js Data Cache (see lib/supabase/admin.ts).
export const fetchCache = "force-no-store";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL?.startsWith("http") ? process.env.NEXT_PUBLIC_SITE_URL : "https://shoot-your-short.vercel.app";
const SHARE_TITLE = "Shoot Your Short – Cultural Section, IIT Patna";
const SHARE_DESC = "Photography Treasure Hunt by the Cultural Section, IIT Patna. Decode the clue, find the place, take the shot.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SHARE_TITLE, template: "%s · Shoot Your Short" },
  // Link preview card (WhatsApp, Instagram, Telegram, LinkedIn, Google)
  openGraph: {
    type: "website",
    siteName: "Shoot Your Short · Cultural Section, IIT Patna",
    title: SHARE_TITLE,
    description: SHARE_DESC,
    url: "/",
    locale: "en_IN",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: "Shoot Your Short – Photography Treasure Hunt by the Cultural Section, IIT Patna" }],
  },
  twitter: { card: "summary_large_image", title: SHARE_TITLE, description: SHARE_DESC, images: ["/og-image.jpg"] },
  description: "Decode cryptic clues, reach the spot, verify GPS and capture the shot. The photography treasure hunt by the Cultural Section, IIT Patna.",
  applicationName: "Shoot Your Short",
  icons: { icon: "/favicon.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Shoot Your Short", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#03060d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        {/* Open the connection to Supabase (realtime, photos) while the page loads */}
        {publicEnv.supabaseUrl.startsWith("https://") && <link rel="preconnect" href={publicEnv.supabaseUrl} crossOrigin="" />}
        <link rel="preload" href="/cultural-logo-72.webp" as="image" type="image/webp" />
      </head>
      <body className="min-h-dvh">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
