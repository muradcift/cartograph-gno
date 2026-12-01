import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CARTOGRAPH — Live onyx-1 Dependency & Security Atlas",
  description:
    "Interactive dependency graph, crossing-surface security analyzer, ABI inspector, and gnoweb explorer for live Gno.land onyx-1 realms and packages.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
