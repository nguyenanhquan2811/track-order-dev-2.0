import { auth } from "@/infrastructure/auth";
import { NextResponse } from "next/server";
import { logger } from "@/infrastructure/logger";
import { createContentSecurityPolicy } from "@/infrastructure/contentSecurityPolicy";
import { isTrustedRequestHost } from "@/infrastructure/appOrigin";
import { classifyApiRoute } from "@/infrastructure/apiRouteAccess";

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

// Next.js Proxy (file convention renamed from middleware → proxy)
export const proxy = auth(async (request) => {
  const { pathname } = request.nextUrl;
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const contentSecurityPolicy = createContentSecurityPolicy(
    nonce,
    process.env.NODE_ENV === "production",
  );
  const forwardedRequestHeaders = new Headers(request.headers);
  forwardedRequestHeaders.set("x-nonce", nonce);
  forwardedRequestHeaders.set("Content-Security-Policy", contentSecurityPolicy);

  const secureResponse = <T extends NextResponse>(response: T): T => {
    response.headers.set("Content-Security-Policy", contentSecurityPolicy);
    return response;
  };
  const nextResponse = () => secureResponse(NextResponse.next({
    request: { headers: forwardedRequestHeaders },
  }));

  try {
    if (!isTrustedRequestHost(request.headers)) {
      return secureResponse(NextResponse.json(
        { success: false, error: "Tên miền yêu cầu không hợp lệ." },
        { status: 421 },
      ));
    }
  } catch (error) {
    logger.error("Canonical application origin is invalid", {
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return secureResponse(NextResponse.json(
      { success: false, error: "Cấu hình ứng dụng chưa hợp lệ." },
      { status: 503 },
    ));
  }
  const apiAccess = classifyApiRoute(pathname);
  const isProtectedApi = apiAccess === "protected";

  const isProtectedPage = protectedPrefixes.some((prefix) => {
    // kiểm tra xem pathname có bắt đầu bằng prefix không, hoặc bằng chính prefix đó
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  });

  if (isProtectedApi && !request.auth) {
    const response = NextResponse.json(
      { success: false, error: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại." },
      {
        status: 401,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      },
    );
    response.cookies.delete("authjs.session-token");
    response.cookies.delete("__Secure-authjs.session-token");
    return secureResponse(response);
  }

  // Trang được bảo vệ: chưa đăng nhập thì chuyển về login.
  if (isProtectedPage && !request.auth) {
    // tạo login url và set callbackUrl bằng pathname để sau khi login xong thì redirect user về đúng pathname
    const loginUrl = new URL("/login", request.nextUrl.origin);

    // set callbackUrl bằng pathname
    loginUrl.searchParams.set("callbackUrl", pathname);
    // redirect sang trang login
    return secureResponse(NextResponse.redirect(loginUrl));
  }


  // Chỉ kiểm tra active với page/API cần user session. Auth, public và internal
  // API có cơ chế riêng nên không được redirect hoặc ép user session tại đây.
  if (request.auth && (isProtectedApi || isProtectedPage)) {
    const isActive = request.auth.user.active;

    if (!isActive) {
      // log để tìm request nào đang trigger loop
      logger.warn("Inactive account redirected", { pathname, method: request.method });

      // Phải signOut để xóa session, tránh vòng lặp
      const response = isProtectedApi
        ? NextResponse.json(
          { success: false, error: "Tài khoản đã bị vô hiệu hóa." },
          {
            status: 403,
            headers: { "Cache-Control": "private, no-store, max-age=0" },
          },
        )
        : NextResponse.redirect(new URL("/login?error=account_deactivated", request.nextUrl.origin));

      // Xóa session cookie
      response.cookies.delete("authjs.session-token");
      response.cookies.delete("__Secure-authjs.session-token");
      return secureResponse(response);
    }
  }

  // cho phép request đi tiếp
  return nextResponse();
});

// Matcher config: chỉ chạy proxy trên các route cần thiết
export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:css|gif|ico|jpeg|jpg|js|png|svg|txt|webmanifest|webp)$).*)",
    "/api/:path*",
  ],
};
