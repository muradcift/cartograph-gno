import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CARTOGRAPH — onyx-1 Dependency & Crossing-Surface Atlas",
  description:
    "Dependency topology, crossing-surface security analyzer, ABI inspector, and gnoweb explorer for live onyx-1 realms and packages.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
