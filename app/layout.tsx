import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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
  title: "GNP — Guess Number Position",
  description: "Think fast. Guess smarter. A real-time number-guessing game for 2–20 players: pick a secret 4-digit number, read the Number and Position clues, and crack your target before they crack you. Rotation mode, shuffled rematches, resume after reload, head-to-head history, Pass & Play, and Play vs AI.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <footer className="bg-slate-950 px-4 py-3 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} Dawit.K
        </footer>
      </body>
    </html>
  );
}
