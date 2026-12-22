"use client";

import { useActionState, useEffect, useRef, useState } from "react";
// import { useSearchParams } from "next/navigation";
import Link from "next/link";
import styles from "./login.module.css";
import { loginAction } from "./actions";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import Script from "next/script";
import { useLoadingScope } from "@/shared/context/LoadingContext";

// login form component
export default function LoginPage({
  callbackUrl,
  initialError
}: {
  callbackUrl?: string
  initialError: string | null
}
) {
  const [state, formAction, isPending] = useActionState(loginAction, {
    success: false,
    error: initialError,
    message: null,
    redirectTo: null,
  });
  useLoadingScope(isPending, "Đang đăng nhập…");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    if (state.success && state.redirectTo) {
      window.location.assign(state.redirectTo);
    }
  }, [state.redirectTo, state.success]);

  // state cho việc xử lý capcha
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null); // Lưu lại ID của widget để xóa

  // render capcha khi component được mount
  useEffect(() => {
    const timer = setTimeout(() => {
      // kích hoạt lại Turnstile thủ công khi Component được render
      if (typeof window !== 'undefined' && window.turnstile && containerRef.current) {
        // Xóa bỏ nội dung cũ bên trong (nếu có) trước khi render lại
        containerRef.current.innerHTML = '';

        // render widget và lưu ID của widget vào ref
        const widgetId = window.turnstile.render(containerRef.current, {
          sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
          callback: (token: string) => {
            setToken(token); // Lưu token vào state
          },
        });

        widgetIdRef.current = widgetId; // Lưu lại ID của widget
      }
    }, 100); // đợi 1 nhịp ngắn để React kịp dựng thẻ div ra DOM rồi mới vẽ

    return () => {
      clearTimeout(timer);
      // Xóa widget khi component unmount để tránh lỗi rò rỉ bộ nhớ
      if (typeof window !== 'undefined' && window.turnstile && widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null; // Reset lại ID
      }
    };
  }, []); // Chạy lại mỗi khi render đầu tiên

  // tự động reset captcha khi có lỗi (vd: sai mật khẩu)
  useEffect(() => {
    // Chỉ chạy khi có lỗi VÀ container đã sẵn sàng
    if (!state.error || !containerRef.current) return;
    const turnstile = window.turnstile;
    if (!turnstile) return;

    // xoá token cũ
    queueMicrotask(() => setToken(""));

    // nếu container không có thì return
    if (!containerRef.current) return;

    // Dọn dẹp widget cũ nếu có
    if (widgetIdRef.current) {
      try {
        turnstile.remove(widgetIdRef.current);
      } catch (e) {
        console.error(e);
      }
      widgetIdRef.current = null;
    }

    containerRef.current.innerHTML = '';

    // Render widget mới và lưu ID
    widgetIdRef.current = turnstile.render(containerRef.current, {
      sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
      callback: (token: string) => {
        setToken(token); // Lưu token vào state
      },
    });

  }, [state]); // Chỉ chạy lại khi giá trị 'state' THAY ĐỔI

  // toggle password visibility
  const togglePassword = () => setShowPassword(!showPassword);

  // render login form
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div className={styles.header}>
          <p className={styles.eyebrow}>Thuận Phúc</p>
          <h1 className={styles.title}>Đăng nhập hệ thống</h1>
          <p className={styles.subtitle}>Theo dõi và quản lý đơn hàng nội bộ</p>
        </div>

        <form className={styles.form} action={formAction}>
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <input type="hidden" name="turnstileResponse" value={token} />

          <label className={styles.field}>
            <span>Số điện thoại</span>
            <input
              type="text"
              name="phone"
              autoComplete="username"
              placeholder="VD: 0987654321"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
          </label>

          <label className={styles.field}>
            <span>Mật khẩu</span>
            <input
              type={showPassword ? "text" : "password"}
              name="password"
              autoComplete="current-password"
              placeholder="Nhập mật khẩu"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <div className={styles.eyeIcon}>
              {showPassword ? (
                <EyeIcon onClick={togglePassword} />
              ) : (
                <EyeOffIcon onClick={togglePassword} />
              )}
            </div>
          </label>

          {/* Capcha Turnstile */}
          <div ref={containerRef} />

          {state?.error ? <p className={styles.error}>{state.error}</p> : null}

          <button className={styles.submit} type="submit" disabled={isPending}>
            {isPending ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>
        </form>

        <div className={styles.footer}>
          <p>
            Chưa có tài khoản? <Link href="/register" prefetch={false}>Đăng ký ngay</Link>
          </p>
        </div>

        {/* Capcha script */}
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
      </section>
    </main>
  );
}
