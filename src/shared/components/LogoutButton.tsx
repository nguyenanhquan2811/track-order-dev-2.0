"use client";

import { signOut } from "next-auth/react";
import styles from "./LogoutButton.module.css";

export function LogoutButton() {
  return (
    <button
      type="button"
      className={styles.button}
      onClick={() => signOut({ callbackUrl: "/login" })}
    >
      Đăng xuất
    </button>
  );
}
