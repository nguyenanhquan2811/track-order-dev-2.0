import { Suspense } from "react";
import LoginPage from "./LoginForm";
import { auth } from "@/infrastructure/auth";
import { redirect } from "next/navigation";
import Script from "next/script";

// login route page
export default async function LoginRoutePage() {
  const session = await auth();
  if (session) {
    redirect("/orders");
  }
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />

      {/* suspense cho phép hiển thị fallback UI trong khi chờ load data */}
      <Suspense fallback={<main>Đang tải...</main>}>
        {/* login page component */}
        <LoginPage />
      </Suspense>
    </>
  );
}
