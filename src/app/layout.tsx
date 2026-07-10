import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next"

// font default của nextjs, có thể dùng các font khác như Roboto, Open Sans...
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// font default của nextjs, có thể dùng các font khác như Roboto, Open Sans...
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// metadata của nextjs, có thể thêm title, description, favicon, Open Graph tags...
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

// RootLayout của nextjs, có thể thêm layout global cho toàn app
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // children là children của route, được truyền từ route con vào
    <html lang="vi" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
