import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "小蜜蜂遊戲 APP",
  description: "Next.js 實作的太空射擊小蜜蜂遊戲",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-TW">
      <body>{children}</body>
    </html>
  );
}
