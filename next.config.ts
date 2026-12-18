import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.vietqr.io",
        pathname: "/image/**",
      },
    ],
  },

  experimental: {
    serverActions: {
      bodySizeLimit: '4mb', // giới hạn của vercel free tier
    },
  },

  // để chạy local
  turbopack: {
    root: __dirname,
  },

  // deploy standalone, tự động tách các file cần thiết để chạy mà không cần toàn bộ mã nguồn ban đầu.
  // nếu là vercel thì không cần standalone
  output: process.env.VERCEL ? undefined : "standalone",

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
