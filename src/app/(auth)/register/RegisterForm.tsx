"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import styles from "./register.module.css";
import { registerAction } from "@/app/(auth)/register/actions";

// interface Role {
//     id: number;
//     name: string;
// }

export default function RegisterForm() {
    const [state, formAction, isPending] = useActionState(registerAction, {} as { error?: string; success?: string });

    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    // const [roleId, setRoleId] = useState("");
    // const [roles, setRoles] = useState<Role[]>([]);

    // Fetch roles
    // useEffect(() => {
    //     async function fetchRoles() {
    //         try {
    //             const res = await fetch("/api/roles");
    //             if (res.ok) {
    //                 const data = await res.json();
    //                 setRoles(data);
    //             }
    //         } catch (err) {
    //             console.error("Failed to fetch roles", err);
    //         }
    //     }
    //     fetchRoles();
    // }, []);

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

                    {/* role */}
                    {/* <label className={styles.field}>
                        <span>Vai trò</span>
                        <select
                            name="roleId"
                            value={roleId}
                            onChange={(e) => setRoleId(e.target.value)}
                            required
                        >
                            <option value="">-- Chọn vai trò --</option>
                            {roles.map((role) => (
                                <option key={role.id} value={role.id}>
                                    {role.name}
                                </option>
                            ))}
                        </select>
                    </label> */}

                    <label className={styles.field}>
                        <span>Mật khẩu</span>
                        <input
                            type="password"
                            name="password"
                            placeholder="Nhập mật khẩu (tối thiểu 6 ký tự)"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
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
                            required
                        />
                    </label>

                    {state?.error ? <p className={styles.error}>{state.error}</p> : null}
                    {state?.success ? <p className={styles.success}>{state.success}</p> : null}

                    <button className={styles.submit} type="submit" disabled={isPending}>
                        {isPending ? "Đang đăng ký..." : "Đăng ký"}
                    </button>
                </form>

                <div className={styles.footer}>
                    <p>
                        Đã có tài khoản? <Link href="/login">Đăng nhập</Link>
                    </p>
                </div>
            </section>
        </main>
    );
}
