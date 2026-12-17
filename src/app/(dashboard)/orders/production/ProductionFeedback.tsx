"use client";

import { useEffect, useState } from "react";
import styles from "./production.module.css";

export const handoff = {
  MARK_NO_STOCK: "Đã báo thiếu hàng. Người tạo đơn lập lệnh cắt tiếp theo.",
  CREATE_CUT_ORDER: "Đã lập lệnh cắt. Thu mua tiếp nhận để đặt nhà cung cấp.",
  CONFIRM_SUPPLIER_ORDER: "Đã xác nhận đặt hàng. Thu mua tiếp tục theo dõi và kéo hàng.",
  START_PULLING: "Đã bắt đầu kéo hàng. Kho nhận hàng và xác minh hai chứng từ.",
  RECEIPT_AND_CONFIRM: "Đã nhập kho. Điều phối có thể bắt đầu cắt.",
  START_CUTTING: "Đã bắt đầu cắt. Điều phối xác nhận khi cắt xong.",
  FINISH_CUTTING: "Đã cắt xong. Tiếp tục giao hàng hoặc để khách tự lấy.",
};

// Only carry a successful command result through the next client navigation.
let pending: { id: number; text: string; expires: number } | undefined;
export function rememberHandoff(id: number, text: string) {
  pending = { id, text, expires: Date.now() + 30000 };
}

export function ProductionFeedback({ orderId }: { orderId: number }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (pending?.id === orderId && pending.expires > Date.now()) setMessage(pending.text);
      pending = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [orderId]);
  return message ? <p role="status" className={styles.alertSuccess}>{message}</p> : null;
}
