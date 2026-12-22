"use client";

import { useActionState, useState, useEffect, useRef } from "react";
import Link from "next/link";
import styles from "./register.module.css";
import { registerAction, type FormState } from "@/app/(auth)/register/actions";
import Script from "next/script";
import { PASSWORD_MIN_LENGTH } from "@/modules/users/passwordPolicy";
import { useLoadingScope } from "@/shared/context/LoadingContext";

export default function RegisterForm() {
    const [state, formAction, isPending] = useActionState(registerAction, {
        success: false,
        error: null,
        message: null,
    } satisfies FormState);
    useLoadingScope(isPending, "Đang đăng ký…");

    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [sms, setSms] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [renderedAt] = useState(() => Date.now());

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
                // đợi 1 nhịp ngắn để React kịp dựng thẻ div ra DOM rồi mới vẽ

                widgetIdRef.current = window.turnstile.render(containerRef.current, {
                    sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
                    callback: () => undefined,
                });
            }
        }, 50); // 50ms để React kịp dựng thẻ div ra DOM rồi mới vẽ

        return () => {
            clearTimeout(timer);
            // Xóa widget khi component unmount để tránh lỗi rò rỉ bộ nhớ
            if (typeof window !== 'undefined' && window.turnstile && widgetIdRef.current) {
                window.turnstile.remove(widgetIdRef.current);
            }
        };
    }, []); // Chạy lại mỗi khi chuyển trang và Form này được lặp lại

    // tự động reset captcha khi có lỗi (vd: sai mật khẩu)
    useEffect(() => {
        // Chỉ chạy khi có lỗi VÀ container đã sẵn sàng
        if (!state.error || !containerRef.current) return;
        const turnstile = window.turnstile;
        if (!turnstile) return;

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
            callback: () => undefined,
        });

    }, [state.error]); // Chỉ chạy lại khi giá trị 'state.error' THAY ĐỔI


    return (
        <main className={styles.page}>
            <section className={styles.card}>
                <div className={styles.header}>
                    <p className={styles.eyebrow}>Thuận Phúc</p>
                    <h1 className={styles.title}>Đăng ký tài khoản</h1>
                    <p className={styles.subtitle}>Tạo tài khoản mới để sử dụng hệ thống</p>
                </div>

                <form className={styles.form} action={formAction}>
                    <label className={styles.field}>
                        <span>Họ và tên</span>
                        <input
                            type="text"
                            name="name"
                            placeholder="Nguyễn Văn A"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                        />
                    </label>

                    <label className={styles.field}>
                        <span>Số điện thoại</span>
                        <input
                            type="text"
                            name="phone"
                            placeholder="VD: 0987654321"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            required
                        />
                    </label>

                    {/* honeypot field :)) */}
                    <input type="hidden" name="rendered_at" value={renderedAt} />
                    <label className={styles.field}>
                        <input
                            type="text"
                            name="SMS"
                            value={sms}
                            onChange={(e) => setSms(e.target.value)}
                            autoComplete="sms-token"
                            tabIndex={-1}
                            style={{ position: "absolute", left: "-9999px" }}
                            aria-hidden="true"
                        />
                    </label>

                    <label className={styles.field}>
                        <span>Mật khẩu</span>
                        <input
                            type="password"
                            name="password"
                            placeholder={`Nhập mật khẩu (tối thiểu ${PASSWORD_MIN_LENGTH} ký tự)`}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            minLength={PASSWORD_MIN_LENGTH}
                            required
                        />
                    </label>

                    <label className={styles.field}>
                        <span>Xác nhận mật khẩu</span>
                        <input
                            type="password"
                            name="confirmPassword"
                            placeholder="Nhập lại mật khẩu"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            minLength={PASSWORD_MIN_LENGTH}
                            required
                        />
                    </label>
                    {/* Capcha Turnstile */}
                    <div ref={containerRef} />

                    {state?.error ? <p className={styles.error}>{state.error}</p> : null}
                    {state.success ? <p className={styles.success}>{state.message}</p> : null}

                    <button className={styles.submit} type="submit" disabled={isPending}>
                        {isPending ? "Đang đăng ký..." : "Đăng ký"}
                    </button>
                </form>

                <div className={styles.footer}>
                    <p>
                        Đã có tài khoản? <Link href="/login" prefetch={false}>Đăng nhập</Link>
                    </p>
                </div>

                <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" />
            </section>
        </main>
    );
}
