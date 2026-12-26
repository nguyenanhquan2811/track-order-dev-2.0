"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Loading from "@/shared/components/Loading";
import {
  fetchAndCacheEpodProof,
  getCachedEpodProof,
  type CachedEpodProof,
} from "./epodProofCache";
import styles from "./DeliveryEpodProofPanel.module.css";

type Proof = CachedEpodProof;

export function DeliveryEpodProofPanel({ orderId }: { orderId: number }) {
  const [proof, setProof] = useState<Proof | null>(() => {
    const cached = getCachedEpodProof(orderId);
    return cached?.status === "found" ? cached.proof : null;
  });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(() => getCachedEpodProof(orderId) === null);

  useEffect(() => {
    let active = true;
    async function load(options?: { silent?: boolean; force?: boolean }) {
      if (!options?.silent) setBusy(true);
      setMessage("");
      const result = await fetchAndCacheEpodProof(orderId, { force: options?.force });
      if (!active) return;
      if (result.status === "found") {
        setProof(result.proof);
      } else if (result.status === "missing") {
        setProof(null);
      } else {
        setProof(null);
        setMessage(result.message);
      }
      setBusy(false);
    }

    const existing = getCachedEpodProof(orderId);
    void load({ silent: existing !== null, force: existing !== null });

    const onSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ orderId?: number }>).detail;
      if (!detail?.orderId || detail.orderId === orderId) {
        const latest = getCachedEpodProof(orderId);
        if (latest?.status === "found") setProof(latest.proof);
        void load({ silent: true, force: true });
      }
    };
    window.addEventListener("epod-signature-saved", onSaved);
    return () => {
      active = false;
      window.removeEventListener("epod-signature-saved", onSaved);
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
