import { Suspense } from "react";
import Loading from "@/shared/components/Loading";
import LoginPage from "./LoginForm";
import { auth } from "@/infrastructure/auth";
import { redirect } from "next/navigation";

const ERROR_MESSAGES: Record<string, string> = {
  account_deactivated: "Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.",
};

export default async function LoginRoutePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string, callbackUrl?: string }>;
}) {
  const session = await auth();
  const { error, callbackUrl } = await searchParams;

  // Đọc đúng error từ URL, không hardcode
  const errorMessage = error ? ERROR_MESSAGES[error] ?? null : null;

  // Nếu đã đăng nhập rồi thì redirect về trang chủ
  // QUAN TRỌNG: không redirect nếu có error (vd: account_deactivated)
  // vì JWT có thể cache active=true cũ → redirect "/" → proxy block → loop vô tận
  if (session && session.user.active !== false && !error) {
    redirect("/");
  }

  return (
    <Suspense fallback={<main><Loading variant="section" label="Đang tải..." /></main>}>
      <LoginPage
        callbackUrl={callbackUrl}
        initialError={errorMessage}
      />
    </Suspense>
  );
}
