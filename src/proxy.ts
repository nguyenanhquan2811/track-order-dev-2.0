import { auth, signOut } from "@/infrastructure/auth";
import { NextResponse } from "next/server";
import isRateLimited, { CleanupRateLimitStore } from "@/lib/rateLimit";
import { getUserActiveStatus } from "./lib/getUserActiveStatus";


console.log("========================= đã chạy proxy ===========================");
/**
 * In-memory rate limiting store.
 * WARNING: Chỉ hoạt động cho single-instance deployment.
 * Với multi-instance (load balancer), cần dùng Redis hoặc external store.
 */

const PUBLIC_RATE_LIMIT = 30; // 30 requests / 60s cho public routes
const AUTH_RATE_LIMIT = 7; //  requests / 60s cho auth routes (login, register)


// Public routes cần rate limit để chống scraping
const publicRateLimitedPaths = ["/api/public/", "/track/"];

// Auth pages cần rate limit riêng (brute-force protection)
const authPaths = ["/api/auth/"];

// Protected routes (yêu cầu đăng nhập)
const protectedPrefixes = [
  "/",
  "/orders",
  "/generateLinkTracking",
  "/notifications",
  "/users",
  "/roles",
  "/audit",
  "/settings",
];


// helper function to cleanup expired entries (throttled)
let requestsSinceCleanup = 0;
const CLEANUP_INTERVAL = 100;

function maybeCleanup() {
  requestsSinceCleanup++;
  if (requestsSinceCleanup < CLEANUP_INTERVAL) return;
  requestsSinceCleanup = 0;
  CleanupRateLimitStore();
}

/**
 * Tạo response 429 Too Many Requests với Retry-After chính xác
 */
function rateLimitResponse(limit: number, retryAfterMs: number): NextResponse {
  const retryAfterSec = Math.ceil(retryAfterMs / 1000) || 1;
  const html = `
  <!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Lỗi 429 - Quá nhiều yêu cầu</title>
  <style>
    body {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      background-color: var(--color-bg);
      color: var(--color-text);
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      margin: 0;
      text-align: center;
    }
    .container {
      background: var(--color-surface);
      padding: 40px;
      border-radius: 10px;
      box-shadow: 0 5px 15px rgba(0,0,0,0.1);
      max-width: 500px;
    }
    h1 {
      color: #e67e22;
      font-size: 72px;
      margin-bottom: 10px;
    }
    p {
      font-size: 18px;
      margin-bottom: 20px;
    }
    .retry-timer {
      font-weight: bold;
      color: #d35400;
      font-size: 20px;
    }
    a {
      color: #3498db;
      text-decoration: none;
      font-weight: bold;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>429</h1>
    <p>Quá nhiều yêu cầu</p>
    <p>Chúng tôi đã nhận quá nhiều yêu cầu từ địa chỉ IP của bạn trong thời gian ngắn.</p>
    <p class="retry-timer">Vui lòng thử lại sau: <span id="retryTime">30</span> giây</p>
    <p>
      <a href="/">Quay về trang chủ</a>
    </p>
  </div>

  <script>
    (function () {
      const timerEl = document.getElementById('retryTime');
      let seconds = parseInt(timerEl.textContent, 10);
      
      const interval = setInterval(() => {
        seconds--;
        timerEl.textContent = seconds;
        if (seconds <= 0) {
          clearInterval(interval);
          window.location.reload();
        }
      }, 1000);
    })();
  </script>
</body>
</html>
  `;
  return new NextResponse(html, {
    status: 429,
    headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": String(retryAfterSec) },
  });
}

// Next.js Proxy (file convention renamed from middleware → proxy)
export const proxy = auth(async (request) => {
  const { pathname } = request.nextUrl;
  // console.log("pathname", pathname);
  // console.log("request", request.nextUrl);
  // Lấy client IP
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";

  // Cleanup expired entries (throttled)
  maybeCleanup();

  // 1. Rate limit cho public routes (tracking, public API)
  const isPublicRoute = publicRateLimitedPaths.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );

  if (isPublicRoute) {
    const result = isRateLimited(ip, "public", PUBLIC_RATE_LIMIT);
    if (result.limited) {
      return rateLimitResponse(PUBLIC_RATE_LIMIT, result.retryAfterMs);
    }
    // Public routes không cần auth → cho đi tiếp
    return NextResponse.next();
  }

  // 2. Rate limit cho auth pages (chống brute-force)
  const isAuthRoute = authPaths.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );

  // proxy.ts — bỏ qua rate-limit ở proxy nếu là Server Action request
  const isServerAction = request.headers.get("next-action") !== null;
  if (!isServerAction) {
    if (isAuthRoute) {
      const result = isRateLimited(ip, "auth", AUTH_RATE_LIMIT);
      if (result.limited) {
        return rateLimitResponse(AUTH_RATE_LIMIT, result.retryAfterMs);
      }
    }
  }

  // 4. Protected routes: chưa login -> redirect về /login
  const isProtected = protectedPrefixes.some((prefix) => {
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


  // check active user
  // Không check với /api/auth/ vì đây là internal Next.js auth endpoints
  // Nếu check → redirect /api/auth/session → browser mất session → loop vô tận
  if (request.auth && !isAuthRoute) {
    const isActive = request.auth.user.active;

    if (!isActive) {
      // DEBUG: log để tìm request nào đang trigger loop
      console.log("[INACTIVE REDIRECT] pathname:", pathname, "| method:", request.method, "| referer:", request.headers.get("referer"));
      // Phải signOut để xóa session, tránh vòng lặp
      const loginUrl = new URL("/login?error=account_deactivated", request.nextUrl.origin);
      const response = NextResponse.redirect(loginUrl);
      // Xóa session cookie
      response.cookies.delete("authjs.session-token");
      response.cookies.delete("__Secure-authjs.session-token");
      return response;
    }
  }

  // cho phép request đi tiếp
  return NextResponse.next();
});

// Matcher config: chỉ chạy proxy trên các route cần thiết
export const config = {
  matcher: [
    "/",
    // "/login", // đã có trong login server action
    // "/register",
    "/orders/:path*",
    "/generateLinkTracking/:path*",
    "/notifications/:path*",
    "/users/:path*",
    "/roles/:path*",
    "/settings/:path*",
    "/audit/:path*",
    "/track/:path*",
    "/api/public/:path*",
    "/api/auth/:path*",
  ],
};

