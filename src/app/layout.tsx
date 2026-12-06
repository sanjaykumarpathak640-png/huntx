import type { Metadata, Viewport } from "next";
// Fonts are served from this site (no render-blocking request to Google Fonts,
// and phones only download the character ranges a page actually uses).
import "@fontsource-variable/manrope";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { ToastProvider } from "@/components/toast";

// Never serve database reads from the Next.js Data Cache (see lib/supabase/admin.ts).
export const fetchCache = "force-no-store";

export const metadata: Metadata = {
  title: { default: "HuntX – Cultural Section, IIT Patna", template: "%s · HuntX" },
  description: "Decode cryptic clues, reach the spot, verify GPS and capture the shot. The photography treasure hunt by the Cultural Section, IIT Patna.",
  applicationName: "HuntX",
  icons: { icon: "/favicon.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "HuntX", statusBarStyle: "black-translucent" },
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
      <body className="min-h-dvh">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
