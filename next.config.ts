import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Thêm đoạn này để Next.js chấp nhận kết nối từ tên miền Ngrok
  // chỉ dùng cho môi trường dev để test với ngrok
  // k được push lên production, vì '*'  của next dev
  // chỉ chấp nhận kết nối từ tên miền Ngrok của bạn hoặc localhost:3000

  allowedDevOrigins: ['*'],
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb', // giới hạn của supabase free tier
    },

  },
  turbopack: {
    root: __dirname,
  },

  // deploy standalone, tự động tách các file cần thiết để chạy mà không cần toàn bộ mã nguồn ban đầu.
  output: 'standalone',

  // 
};

export default nextConfig;
