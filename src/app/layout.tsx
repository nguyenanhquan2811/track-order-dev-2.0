import type { Metadata } from "next";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next"


export const metadata: Metadata = {
  title: "Track Order",
  description: "Hệ thống quản lý và theo dõi đơn hàng nội bộ",

  icons: {
    apple: '/apple-touch-icon.png',
  },
  // ép safari ẩn thanh URL
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Track Order',
    startupImage: "/splash.png"
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

// RootLayout
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
