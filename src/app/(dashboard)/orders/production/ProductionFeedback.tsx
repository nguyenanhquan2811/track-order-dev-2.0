"use client";

import { useEffect, useState } from "react";
import styles from "./production.module.css";

export const handoff = {
  MARK_NO_STOCK: "Đã chuyển sang Chưa có hàng. Sales tạo đơn sẽ lập lệnh cắt.",
  CREATE_CUT_ORDER: "Đã lập lệnh cắt. Thu mua đã nhận thông báo để đặt nhà cung cấp.",
  CONFIRM_SUPPLIER_ORDER: "Đã xác nhận đặt NCC. Thu mua tiếp tục theo dõi kéo hàng.",
  START_PULLING: "Đã chuyển sang Đang kéo. Kho đã nhận thông báo để chụp chứng từ nhập kho.",
  RECEIPT_AND_CONFIRM: "Đã xác nhận nhập kho. Điều phối đã nhận thông báo để xác nhận đã có hàng.",
  CONFIRM_STOCK_READY: "Đơn đã chuyển sang Đã có hàng. Điều phối có thể bấm Bắt đầu soạn.",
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
