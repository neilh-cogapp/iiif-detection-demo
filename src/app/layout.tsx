import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Color chart crop detection",
  description:
    "Detect and crop colour calibration charts from cultural heritage images — all in the browser.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
