import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { WhoIamButton } from "./components/who-iam-button";
import "./globals.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "Team Bot Dashboard",
  description: "Manage bots, rooms, entities, and pipeline activity",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <header
          style={{
            display: "flex",
            justifyContent: "flex-end",
            padding: "0.5rem 1rem",
          }}
        >
          <WhoIamButton />
        </header>
        {children}
      </body>
    </html>
  );
}
