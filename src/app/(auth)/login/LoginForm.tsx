"use client";

import { useActionState, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import styles from "./login.module.css";
import { loginAction } from "./actions";
import { EyeIcon, EyeOffIcon } from "lucide-react";

// login form component
export default function LoginPage() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") ?? "/";

  const [state, formAction, isPending] = useActionState(loginAction, { error: null });
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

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
          <div className="cf-turnstile" data-sitekey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY} />

          {state?.error ? <p className={styles.error}>{state.error}</p> : null}

          <button className={styles.submit} type="submit" disabled={isPending}>
            {isPending ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>
        </form>

        <div className={styles.footer}>
          <p>
            Chưa có tài khoản? <Link href="/register">Đăng ký ngay</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
