"use client";

import { useEffect, useState } from "react";
import styles from "./production.module.css";

export const handoff = {
  MARK_NO_STOCK: "Đã chuyển sang Chưa có hàng. Sales tạo đơn sẽ lập lệnh cắt.",
  CREATE_CUT_ORDER_CUTTING: "Đã lập lệnh cắt. Điều phối đã nhận thông báo để xác nhận Đang cắt.",
  CREATE_CUT_ORDER_PULLING: "Đã lập lệnh cắt. Thu mua đã nhận thông báo để xác nhận Đang kéo.",
  START_CUTTING: "Đã chuyển sang Đang cắt. Khi cắt xong hãy xác nhận Đã có hàng.",
  FINISH_CUTTING: "Đơn đã chuyển sang Đã có hàng. Điều phối có thể bấm Bắt đầu soạn.",
  START_PULLING: "Đã xác nhận đã đặt NCC và chuyển sang Đang kéo. Kho đã nhận thông báo để chụp ảnh nhập kho.",
  CONFIRM_WAREHOUSE_RECEIPT: "Đã xác nhận nhập kho và chuyển sang Đã có hàng. Điều phối đã nhận thông báo để bắt đầu soạn.",
  SWITCH_TRACK_CUTTING: "Đã chuyển hướng sang Đang cắt và gửi thông báo cho Điều phối.",
  SWITCH_TRACK_PULLING: "Đã chuyển hướng sang Đang kéo và gửi thông báo cho bộ phận phụ trách.",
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
