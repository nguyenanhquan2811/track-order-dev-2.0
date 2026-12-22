"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PhotoType } from "@prisma/client";
import { Scissors, Truck } from "lucide-react";
import { advanceProductionAction } from "@/modules/orders/productionActions";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import type { ProductionTrack } from "@/modules/orders/domain/productionStateMachine";
import type { ProductionDetail } from "@/modules/orders/productionQueries";
import { CopyButton } from "@/shared/components/CopyButton";
import PhotoUploadSection, { type OrderPhotoView } from "@/shared/components/order/OrderPhotos";
import Loading from "@/shared/components/Loading";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import { productionStageLabel, productionTrackLabel } from "@/modules/orders/productionStageLabels";
import { handoff } from "./ProductionFeedback";
import styles from "./production.module.css";

export type ProductionOnlyAction =
  | "MARK_NO_STOCK"
  | "CREATE_CUT_ORDER"
  | "START_CUTTING"
  | "FINISH_CUTTING"
  | "START_PULLING"
  | "CONFIRM_WAREHOUSE_RECEIPT"
  | "SWITCH_TRACK";

type Props = {
  detail: ProductionDetail | null;
  canMarkNoStock?: boolean;
  orderId: number;
  orderVersion: number;
  warehouseReceiptPhotos?: OrderPhotoView[];
  onlyAction?: ProductionOnlyAction;
  requireReadbackOnUnknown?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onUploadStateChange?: (uploading: boolean, inputId: string) => void;
  onCompleted?: (message: string) => void;
};

export function ProductionPanel(props: Props) {
  const [completed, setCompleted] = useState("");
  const router = useRouter();
  const active = props.detail?.case;
  const key = `${props.orderId}:${props.orderVersion}:${active?.caseId ?? "-"}:${active?.cycle ?? 0}:${active?.caseVersion ?? 0}:${props.detail?.nextTrack ?? "-"}:${props.detail?.allowedActions.join(",") ?? ""}`;
  return (
    <>
      {completed && <p role="status" className={styles.alertSuccess}>{completed}</p>}
      <ProductionPanelBody
        key={key}
        {...props}
        onCompleted={props.onCompleted ?? ((message) => {
          setCompleted(message);
          router.refresh();
        })}
      />
    </>
  );
}

function ProductionPanelBody({
  detail,
  canMarkNoStock = false,
  orderId,
  orderVersion,
  warehouseReceiptPhotos = [],
  onlyAction,
  requireReadbackOnUnknown = false,
  onDirtyChange,
  onUploadStateChange,
  onCompleted,
}: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  useLoadingScope(busy, "Đang cập nhật tiến độ…");
  const [error, setError] = useState("");
  const [needsReadback, setNeedsReadback] = useState(false);
  const [cutText, setCutText] = useState(detail?.cutOrderText ?? "");
  const [slaText, setSlaText] = useState(detail?.requestedSlaText ?? "");
  const [nextTrack, setNextTrack] = useState<ProductionTrack | "">("");
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const canUploadReceipt = detail?.allowedActions.includes("UPLOAD_RECEIPT") ?? false;
  const canConfirmReceipt = detail?.allowedActions.includes("CONFIRM_WAREHOUSE_RECEIPT") ?? false;
  const hasWarehouseReceiptPhoto = warehouseReceiptPhotos.length > 0;

  const initialCutText = detail?.cutOrderText ?? "";
  const initialSlaText = detail?.requestedSlaText ?? "";
  const isDirty = cutText !== initialCutText || slaText !== initialSlaText || nextTrack !== "" || uploadingReceipt;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const handleUploadStateChange = useCallback((uploading: boolean, inputId: string) => {
    setUploadingReceipt(uploading);
    onUploadStateChange?.(uploading, inputId);
  }, [onUploadStateChange]);

  const runAction = (
    action: "CREATE_CUT_ORDER" | "START_CUTTING" | "FINISH_CUTTING" | "START_PULLING" | "CONFIRM_WAREHOUSE_RECEIPT" | "SWITCH_TRACK",
    targetTrack?: ProductionTrack,
  ) => {
    if (!detail?.allowedActions.includes(action) || busy) return;
    if (action === "CREATE_CUT_ORDER" && !nextTrack) {
      setError("Vui lòng chọn hướng xử lý tiếp theo (Đang cắt hoặc Đang kéo).");
      return;
    }
    if (action === "CONFIRM_WAREHOUSE_RECEIPT" && (!hasWarehouseReceiptPhoto || uploadingReceipt)) {
      return;
    }
    setError("");
    startTransition(async () => {
      const scope = { orderId: detail.orderId, orderVersion: detail.orderVersion, case: detail.case };
      const payload = action === "CREATE_CUT_ORDER"
        ? { ...scope, action, cutOrderText: cutText, requestedSlaText: slaText, nextTrack }
        : action === "SWITCH_TRACK"
          ? { ...scope, action, targetTrack }
          : { ...scope, action };
      try {
        const result = await advanceProductionAction(payload);
        if (!result.success) {
          setError(result.error.message);
          return;
        }
        const message = action === "CREATE_CUT_ORDER"
          ? nextTrack === "CUTTING" ? handoff.CREATE_CUT_ORDER_CUTTING : handoff.CREATE_CUT_ORDER_PULLING
          : action === "SWITCH_TRACK"
            ? targetTrack === "CUTTING" ? handoff.SWITCH_TRACK_CUTTING : handoff.SWITCH_TRACK_PULLING
            : handoff[action];
        onCompleted?.(message);
      } catch {
        if (requireReadbackOnUnknown) setNeedsReadback(true);
        else setError("Không thể cập nhật tiến độ. Hãy tải lại và thử lại.");
      }
    });
  };

  const markNoStock = () => {
    if (!canMarkNoStock || busy) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await transitionOrderStatusCommand({
          orderId,
          version: orderVersion,
          expectedOrderStatus: "CREATED",
          toStatus: "NO_STOCK",
        });
        if (!result.success) setError(result.error.message);
        else onCompleted?.(handoff.MARK_NO_STOCK);
      } catch {
        if (requireReadbackOnUnknown) setNeedsReadback(true);
        else setError("Không thể ghi nhận thiếu hàng. Hãy tải lại.");
      }
    });
  };

  if (needsReadback) {
    return (
      <p role="alert" className={styles.alertError}>
        Chưa xác nhận được kết quả lưu. Tải lại hồ sơ để kiểm tra trước khi thao tác tiếp.{" "}
        <button type="button" className={styles.inlineRetryBtn} onClick={() => window.location.reload()}>
          Tải lại hồ sơ
        </button>
      </p>
    );
  }

  const messages = (
    <>
      {error && (
        <p role="alert" className={styles.alertError}>
          {error}{" "}
          <button type="button" className={styles.inlineRetryBtn} onClick={() => router.refresh()}>
            Cập nhật trang
          </button>
        </p>
      )}
      {busy && (
        <p className={styles.statusBanner}>
          <Loading variant="inline" size="sm" label="Đang lưu…" />
        </p>
      )}
    </>
  );

  if (!detail) {
    return (
      <section aria-labelledby="production-title" className={styles.panel}>
        {!onlyAction && <h2 id="production-title" className={styles.panelTitle}>Tiến độ hàng thiếu</h2>}
        {canMarkNoStock && (!onlyAction || onlyAction === "MARK_NO_STOCK") ? (
          <div className={styles.actionBar}>
            <button type="button" className={styles.primaryBtn} disabled={busy} onClick={markNoStock}>
              Ghi nhận thiếu hàng
            </button>
          </div>
        ) : (
          <p className={styles.emptyNote}>Chưa có thông tin lệnh cắt.</p>
        )}
        {messages}
      </section>
    );
  }

  const showSection = (target: ProductionOnlyAction) => !onlyAction || onlyAction === target;
  const stageClass = styles[`stage_${detail.stage}` as keyof typeof styles] ?? "";
  const currentTrack: ProductionTrack | null =
    detail.stage === "CUTTING"
      ? "CUTTING"
      : detail.stage === "PULLING"
        ? "PULLING"
        : detail.nextTrack;
  const switchTargetTrack: ProductionTrack | null = currentTrack
    ? currentTrack === "CUTTING" ? "PULLING" : "CUTTING"
    : null;

  return (
    <section aria-labelledby="production-title" className={styles.panel}>
      {!onlyAction && (
        <div className={styles.panelHeader}>
          <h2 id="production-title" className={styles.panelTitle}>Tiến độ hàng thiếu</h2>
          <div className={styles.stageSummaryRow}>
            <span className={`${styles.stagePill} ${stageClass}`}>{productionStageLabel[detail.stage]}</span>
            {detail.stage === "CUT_ORDER_CREATED" && detail.nextTrack && (
              <span className={styles.metaBadge}>Hướng: {productionTrackLabel[detail.nextTrack]}</span>
            )}
          </div>
        </div>
      )}
      {onlyAction && (
        <div className={styles.stageSummaryRow}>
          <span className={`${styles.stagePill} ${stageClass}`}>{productionStageLabel[detail.stage]}</span>
          {detail.stage === "CUT_ORDER_CREATED" && detail.nextTrack && (
            <span className={styles.metaBadge}>Hướng: {productionTrackLabel[detail.nextTrack]}</span>
          )}
        </div>
      )}

      {(detail.cutOrderText || detail.requestedSlaText) && (
        <div className={styles.infoGrid}>
          {detail.cutOrderText && (
            <div className={`${styles.infoBox} ${styles.infoBoxWide}`}>
              <div className={styles.infoBoxHeader}>
                <span className={styles.infoLabel}>Lệnh cắt</span>
                <CopyButton
                  text={detail.cutOrderText}
                  title="Sao chép nội dung lệnh cắt"
                  ariaLabel="Sao chép nội dung lệnh cắt"
                  className={styles.copyMiniBtn}
                />
              </div>
              <span className={`${styles.infoValue} ${styles.infoValuePre}`}>{detail.cutOrderText}</span>
            </div>
          )}
          {detail.requestedSlaText && (
            <div className={`${styles.infoBox} ${styles.infoBoxWide}`}>
              <span className={styles.infoLabel}>Yêu cầu hạn SLA</span>
              <span className={styles.infoValue}>{detail.requestedSlaText}</span>
            </div>
          )}
        </div>
      )}

      {showSection("CREATE_CUT_ORDER") && detail.allowedActions.includes("CREATE_CUT_ORDER") && (
        <fieldset disabled={busy} className={styles.fieldset}>
          <legend className={styles.legend}>LỆNH CẮT</legend>
          <label className={styles.fieldLabel}>
            <span>Mã / quy cách / số lượng / đơn vị</span>
            <textarea
              className={styles.textarea}
              value={cutText}
              onChange={(e) => setCutText(e.target.value)}
              maxLength={10000}
              rows={4}
            />
          </label>
          <label className={styles.fieldLabel}>
            <span>Yêu cầu hạn SLA</span>
            <input
              className={styles.input}
              value={slaText}
              onChange={(e) => setSlaText(e.target.value)}
              maxLength={2000}
            />
          </label>
          <div className={styles.fieldLabel}>
            <span id="panel-next-track-label">Trạng thái tiếp theo</span>
            <div className={styles.trackToggleGroup} role="radiogroup" aria-labelledby="panel-next-track-label">
              <button
                type="button"
                role="radio"
                aria-checked={nextTrack === "CUTTING"}
                onClick={() => setNextTrack("CUTTING")}
                className={`${styles.trackOptionBtn} ${nextTrack === "CUTTING" ? styles.trackOptionActive : ""}`}
              >
                <Scissors size={15} aria-hidden="true" />
                <span>
                  <strong>Đang cắt</strong>
                  <small>Báo Điều phối</small>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={nextTrack === "PULLING"}
                onClick={() => setNextTrack("PULLING")}
                className={`${styles.trackOptionBtn} ${nextTrack === "PULLING" ? styles.trackOptionActive : ""}`}
              >
                <Truck size={15} aria-hidden="true" />
                <span>
                  <strong>Đang kéo</strong>
                  <small>Báo Thu mua</small>
                </span>
              </button>
            </div>
          </div>
          <p className={styles.helperText}>
            {nextTrack === "CUTTING"
              ? "Không thay hạn giao gốc. Đơn ở trạng thái Lệnh cắt và báo ngay cho Điều phối."
              : nextTrack === "PULLING"
                ? "Không thay hạn giao gốc. Đơn ở trạng thái Lệnh cắt và báo ngay cho Thu mua."
                : "Không thay hạn giao gốc. Chọn hướng xử lý để gửi thông báo đúng bộ phận."}
          </p>
          <div className={styles.actionBar}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={!cutText.trim() || !slaText.trim() || !nextTrack}
              onClick={() => runAction("CREATE_CUT_ORDER")}
            >
              Lập lệnh cắt
            </button>
          </div>
        </fieldset>
      )}

      {showSection("START_CUTTING") && detail.allowedActions.includes("START_CUTTING") && (
        <div className={styles.actionBar}>
          <button type="button" className={styles.primaryBtn} disabled={busy} onClick={() => runAction("START_CUTTING")}>
            Xác nhận đang cắt
          </button>
        </div>
      )}

      {showSection("FINISH_CUTTING") && detail.allowedActions.includes("FINISH_CUTTING") && (
        <div className={styles.actionBar}>
          <button type="button" className={styles.primaryBtn} disabled={busy} onClick={() => runAction("FINISH_CUTTING")}>
            Xác nhận đã cắt xong (Đã có hàng)
          </button>
        </div>
      )}

      {showSection("START_PULLING") && detail.allowedActions.includes("START_PULLING") && (
        <div className={styles.stackGap}>
          <p className={styles.helperText}>
            Sau khi đặt hàng nhà cung cấp, bấm xác nhận để chuyển đơn sang <strong>Đang kéo</strong> và báo cho Kho tiếp nhận.
          </p>
          <div className={styles.actionBar}>
            <button type="button" className={styles.primaryBtn} disabled={busy} onClick={() => runAction("START_PULLING")}>
              Xác nhận đã đặt NCC &amp; chuyển Đang kéo
            </button>
          </div>
        </div>
      )}

      {showSection("CONFIRM_WAREHOUSE_RECEIPT") && (canUploadReceipt || canConfirmReceipt) && (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Ảnh chụp xác nhận nhập kho</legend>
          {canUploadReceipt && (
            <div className={styles.proofCard}>
              <PhotoUploadSection
                orderId={orderId}
                photoType={PhotoType.WAREHOUSE_RECEIPT}
                label="Ảnh chụp xác nhận nhập kho *"
                existingPhotos={warehouseReceiptPhotos}
                onUploadingChange={handleUploadStateChange}
                onSavedChange={() => router.refresh()}
              />
            </div>
          )}
          {!hasWarehouseReceiptPhoto && !uploadingReceipt && (
            <p role="status" className={styles.statusBanner}>
              Cần chụp hoặc tải lên tối thiểu 1 ảnh nhập kho để xác nhận Đã có hàng.
            </p>
          )}
          {canConfirmReceipt && (
            <div className={styles.actionBar}>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={busy || uploadingReceipt || !hasWarehouseReceiptPhoto}
                onClick={() => runAction("CONFIRM_WAREHOUSE_RECEIPT")}
              >
                Xác nhận đã có hàng
              </button>
            </div>
          )}
        </fieldset>
      )}

      {showSection("SWITCH_TRACK") && detail.allowedActions.includes("SWITCH_TRACK") && switchTargetTrack && (
        <div className={styles.stackGap}>
          <p className={styles.helperText}>
            {detail.stage === "CUT_ORDER_CREATED"
              ? `Đơn vẫn ở trạng thái Lệnh cắt. Chuyển hướng sang ${productionTrackLabel[switchTargetTrack]} sẽ gửi thông báo cho ${switchTargetTrack === "CUTTING" ? "Điều phối" : "Thu mua"}.`
              : `Đơn sẽ chuyển thẳng sang trạng thái ${productionTrackLabel[switchTargetTrack]} và gửi thông báo cho ${switchTargetTrack === "CUTTING" ? "Điều phối" : "Kho"}.`}
          </p>
          <div className={styles.actionBar}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={busy}
              onClick={() => runAction("SWITCH_TRACK", switchTargetTrack)}
            >
              {switchTargetTrack === "CUTTING" ? "Xác nhận chuyển sang Đang cắt" : "Xác nhận chuyển sang Đang kéo"}
            </button>
          </div>
        </div>
      )}

      {messages}
    </section>
  );
}
