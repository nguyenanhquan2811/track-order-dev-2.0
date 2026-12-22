"use client";

import { useRouter } from "next/navigation";
import { ViewImageMulti } from "@/shared/components/order/OrderPhotos";
import type { WarehouseReceiptPhotoView } from "@/modules/orders/productionQueries";
import { formatDateTime } from "@/shared/utils/dateTime";
import styles from "./orderDetailUx.module.css";

const RECEIPT_KINDS = ["GOODS", "DELIVERY_NOTE"] as const;
const RECEIPT_KIND_LABELS = {
  GOODS: "Ảnh hàng hóa",
  DELIVERY_NOTE: "Ảnh phiếu giao hàng",
} as const;

export function WarehouseReceiptPhotosSection({
  receipts,
}: {
  receipts: readonly WarehouseReceiptPhotoView[];
}) {
  if (receipts.length === 0) return null;
  return <WarehouseReceiptPhotosList receipts={receipts} />;
}

function WarehouseReceiptPhotosList({
  receipts,
}: {
  receipts: readonly WarehouseReceiptPhotoView[];
}) {
  const router = useRouter();
  const goodsCount = receipts.filter((item) => item.kind === "GOODS").length;
  const noteCount = receipts.filter((item) => item.kind === "DELIVERY_NOTE").length;

  const groups: Array<{ cycle: number; consumedAt: string; items: WarehouseReceiptPhotoView[] }> = [];
  for (const receipt of receipts) {
    const existing = groups.find((group) => group.cycle === receipt.cycle);
    if (existing) existing.items.push(receipt);
    else groups.push({ cycle: receipt.cycle, consumedAt: receipt.consumedAt, items: [receipt] });
  }

  const hasMultipleCycles = groups.length > 1;

  return (
    <div className={styles.stack} aria-label="Ảnh nhập kho">
      <div className={`${styles.sectionLine} ${styles.rule}`}>
        <h3>Ảnh nhập kho</h3>
        <small>
          Hàng hóa: {goodsCount} · Phiếu giao: {noteCount}
        </small>
      </div>

      {groups.map((group) => (
        <div key={group.cycle} className={styles.proofBox}>
          <p className={styles.metaTimestamp}>
            {hasMultipleCycles ? `Đợt ${group.cycle} · ` : ""}
            Xác nhận nhập lúc {formatDateTime(new Date(group.consumedAt))}
          </p>
          {RECEIPT_KINDS.map((kind) => {
            const items = group.items.filter((item) => item.kind === kind);
            if (items.length === 0) return null;
            const previews = items.flatMap(({ evidenceId, viewUrl }) =>
              viewUrl ? [{ evidenceId, viewUrl }] : [],
            );
            const unavailableCount = items.length - previews.length;
            return (
              <div key={kind} className={styles.receiptGroup}>
                <small className={styles.receiptKindLabel}>{RECEIPT_KIND_LABELS[kind]}</small>
                {previews.length > 0 && (
                  <ViewImageMulti
                    filePaths={previews.map((item) => item.viewUrl)}
                    thumbnailPaths={previews.map((item) => item.viewUrl)}
                    photoIds={previews.map((item) => item.evidenceId)}
                    deletePermission={false}
                    onReload={() => router.refresh()}
                  />
                )}
                {unavailableCount > 0 && (
                  <div className={styles.receiptUnavailableRow}>
                    <span className={styles.metaTimestamp}>
                      Chưa tải được {unavailableCount} ảnh xem trước.
                    </span>
                    <button
                      type="button"
                      className={styles.plainBtn}
                      onClick={() => router.refresh()}
                    >
                      Tải lại
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
