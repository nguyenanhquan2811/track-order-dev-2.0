import { auth } from "@/infrastructure/auth";
import { NextResponse } from "next/server";

// In-memory rate limiting store (for dev/single instance only)
const rateLimitStore = new Map<string, { count: number; resetTime: number }>();

// Rate limit config: 30 requests per 60 seconds per IP for public routes
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 1000;

// Public routes that need rate limiting to prevent scraping
const publicRateLimitedPaths = [
  "/api/public/",
  "/track/",
];

// Check if request should be rate limited
function isRateLimited(ip: string, pathname: string): boolean {
  const now = Date.now();
  const key = `${ip}:${pathname.split('/')[1] || 'public'}`; // Group by top level path

  const record = rateLimitStore.get(key);

  if (!record || now > record.resetTime) {
    // Reset or initialize
    rateLimitStore.set(key, {
      count: 1,
      resetTime: now + RATE_WINDOW_MS,
    });
    return false;
  }

  if (record.count >= RATE_LIMIT) {
    return true;
  }

  record.count++;
  return false;
}

/**
 * Clean up old entries periodically (simple memory management)
 */
function cleanupRateLimitStore() {
  const now = Date.now();
  for (const [key, record] of rateLimitStore.entries()) {
    if (now > record.resetTime) {
      rateLimitStore.delete(key);
    }
  }
}

// danh sách các route được bảo vệ (yêu cầu login)
const protectedPrefixes = [
  "/",
  "/orders",
  "/generateLinkTracking",
  "/users",
  "/roles",
  "/audit-logs",
];

// middleware của nextjs, dùng để bảo vệ các route và redirect user
export default auth((request) => {
  const { pathname } = request.nextUrl;
  // Get client IP safely (NextAuth middleware types don't expose .ip directly)
  const ip =
    (request.headers.get("x-forwarded-for")?.split(",")[0] || "") ||
    request.headers.get("x-real-ip") ||
    "unknown";

  // Rate limiting for public tracking routes
  const isPublicRoute = publicRateLimitedPaths.some((prefix) =>
    pathname === prefix || pathname.startsWith(prefix)
  );

  // Check rate limit for public routes and api login page
  if (isPublicRoute || pathname === "/api/auth/login") {
    cleanupRateLimitStore();

    // Check rate limit for public routes
    if (isRateLimited(ip, pathname)) {
      return new NextResponse(
        JSON.stringify({
          error: "Too many requests. Vui lòng thử lại sau.",
          retryAfter: Math.ceil(RATE_WINDOW_MS / 1000),
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(Math.ceil(RATE_WINDOW_MS / 1000)),
            "X-RateLimit-Limit": String(RATE_LIMIT),
            "X-RateLimit-Remaining": "0",
          },
        }
      );
    }
  }

  // các route được bảo vệ để kiểm tra xem có phải là route cần login không
  // tức là user phải đăng nhập thì mới được truy cập các route này
  const isProtected = protectedPrefixes.some((prefix) => {
    // nếu prefix là "/" thì chỉ kiểm tra khi pathname là "/", tức là trang chủ
    if (prefix === "/") {
      return pathname === "/";
    }
    // kiểm tra xem pathname có bắt đầu bằng prefix không, hoặc bằng chính prefix đó
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });

  // nếu route được bảo vệ và user chưa đăng nhập thì redirect sang trang login
  if (isProtected && !request.auth) {
    // tạo login url và set callbackUrl bằng pathname để sau khi login xong thì redirect user về đúng pathname
    const loginUrl = new URL("/login", request.nextUrl.origin);

    // set callbackUrl bằng pathname
    loginUrl.searchParams.set("callbackUrl", pathname);
    // redirect sang trang login
    return NextResponse.redirect(loginUrl);
  }

  // nếu route là login và user đã đăng nhập thì redirect sang trang dashboard
  if (pathname === "/login" && request.auth) {
    return NextResponse.redirect(new URL("/orders", request.nextUrl.origin));
  }

  // cho phép request đi tiếp
  return NextResponse.next();
});

// config cho middleware để chỉ chạy middleware với các route được chỉ định, không chạy với các route khác
export const config = {
  matcher: [
    "/",
    "/login",
    "/orders/:path*",
    "/generateLinkTracking/:path*",
    "/users/:path*",
    "/roles/:path*",
    "/audit-logs/:path*",
    "/track/:path*",
    "/api/public/:path*",
  ],
};
