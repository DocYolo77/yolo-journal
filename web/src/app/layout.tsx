import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";
import { DictationButton } from "@/components/dictation/dictation-button";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "yolo-journal",
  description: "Journal OS — Daily Review, Shadowlist & Weekly Review",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = (await cookies()).get("journal-theme")?.value === "dark" ? "dark" : "sand";
  return (
    <html
      lang="de"
      className={`${inter.variable} ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body data-theme={theme} className="min-h-full bg-background text-foreground">
        <AppShell initialTheme={theme}>{children}</AppShell>
        <DictationButton />
      </body>
    </html>
  );
}
