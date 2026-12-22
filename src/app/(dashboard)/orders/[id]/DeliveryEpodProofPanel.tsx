"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { getDeliveryEpodProofAction } from "@/modules/orders/actions";
import Loading from "@/shared/components/Loading";
import styles from "./DeliveryEpodProofPanel.module.css";
type Proof = { recipientName: string; recipientType: string; deliveredItems: unknown; signaturePng: string; capturedAt: string; actor: { name: string } };
export function DeliveryEpodProofPanel({ orderId }: { orderId: number }) {
  const [proof, setProof] = useState<Proof | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setMessage("");
      setProof(null);
      try {
        const result = await getDeliveryEpodProofAction({ orderId });
        if (!active) return;
        if (!result.success) {
          if (result.error.code !== "NOT_FOUND") {
            setMessage(result.error.message);
          }
          return;
        }
        setProof(result.data as Proof);
      } catch {
        if (active) setMessage("Không thể tải bằng chứng.");
      } finally {
        if (active) setBusy(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [orderId]);

  if (!busy && !message && !proof) return null;

  const deliveredItems = Array.isArray(proof?.deliveredItems) ? proof.deliveredItems : [];
  return (
    <section className={styles.panel} aria-label="Bằng chứng ký nhận">
      {busy && <Loading variant="inline" size="sm" label="Đang tải chữ ký điện tử…" className={styles.loading} />}
      {message && <p className={styles.error} role="alert">{message}</p>}
      {proof && (
        <div className={styles.proof}>
          <div className={styles.meta}>
            <p className={styles.recipient}>
              Người nhận: {proof.recipientName} · {proof.recipientType === "CUSTOMER" ? "Khách hàng" : "Người nhận thay"}
            </p>
            <p className={styles.timestamp}>
              Ghi nhận lúc: {new Date(proof.capturedAt).toLocaleString("vi-VN")} · Nhân viên: {proof.actor.name}
            </p>
          </div>
          {deliveredItems.length > 0 && (
            <ul className={styles.items}>
              {deliveredItems.map((v, i) => {
                const row = v as { name?: string; quantity?: number; unit?: string };
                return (
                  <li key={i} className={styles.item}>{row.name} · {row.quantity} {row.unit}</li>
                );
              })}
            </ul>
          )}

          <div className={styles.signatureWrap}>
            <Image
              unoptimized
              width={900}
              height={320}
              alt="Chữ ký người nhận"
              src={`data:image/png;base64,${proof.signaturePng}`}
              className={styles.signature}
            />
          </div>
        </div>
      )}
    </section>
  );
}
