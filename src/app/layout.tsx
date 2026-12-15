import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { APP_NAME, APP_TAGLINE, FULL_DISCLAIMER } from "@/lib/constants";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: `${APP_NAME} — Pre-Authorization Engine`,
  description: APP_TAGLINE,
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg" },
  applicationName: APP_NAME,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-CA"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <div className="flex-1 flex flex-col">{children}</div>
        {/* Persistent regulatory footer — rendered on every screen and PDF export. */}
        <footer className="border-t border-slate-200 bg-white px-4 py-4 text-xs leading-5 text-slate-500 sm:px-6">
          <p className="mx-auto max-w-6xl">{FULL_DISCLAIMER}</p>
        </footer>
      </body>
    </html>
  );
}
