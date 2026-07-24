import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
  output: 'standalone',
};

export default nextConfig;
