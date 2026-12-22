import type { Metadata } from "next";
import { Suspense } from "react";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { LoadingProvider } from "@/shared/context/LoadingContext";
import { NavigationLoadingListener } from "@/shared/components/navigation/NavigationLoadingListener";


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
        <LoadingProvider>
          <Suspense fallback={null}>
            <NavigationLoadingListener />
          </Suspense>
          {children}
        </LoadingProvider>
        <Analytics />
      </body>
    </html>
  );
}
