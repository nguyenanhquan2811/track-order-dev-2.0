import { Suspense } from "react";
import LoginPage from "./LoginForm";

// login route page
export default function LoginRoutePage() {
  return (
    // suspense cho phép hiển thị fallback UI trong khi chờ load data
    <Suspense fallback={<main>Đang tải...</main>}>
      {/* login page component */}
      <LoginPage />
    </Suspense>
  );
}
