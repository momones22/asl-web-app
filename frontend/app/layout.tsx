import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ASL Communication Assistant",
  description: "American Sign Language Recognition and Communication Platform",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="font-sans">
      <body>{children}</body>
    </html>
  );
}
