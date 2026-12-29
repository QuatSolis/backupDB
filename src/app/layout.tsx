import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";

export const metadata: Metadata = {
  title: "MySQL Backup Hub - Vercel & Cloudflare D1/R2 定时备份中心",
  description:
    "基于 Vercel Next.js + Cloudflare D1 基表 + Cloudflare Workers 定时调度 + Cloudflare R2 对象存储的多源 MySQL 自动备份管理平台",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
