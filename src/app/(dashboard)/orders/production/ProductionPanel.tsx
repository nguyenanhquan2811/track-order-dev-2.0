"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { advanceProductionAction, createProductionSupplierAction } from "@/modules/orders/productionActions";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import { confirmProductionReceiptAction, discardProductionReceiptAction, getProductionReceiptStatusAction } from "@/modules/orders/productionReceiptActions";
import { retryProductionReceiptVerification, uploadProductionReceipt } from "@/modules/orders/client/uploadProductionReceipt";
import { orderErrors, orderResult } from "@/modules/orders/domain/types";
import { RECEIPT_MIME_TYPES } from "@/modules/orders/photoPolicy";
import type { ProductionDetail } from "@/modules/orders/productionQueries";
import type { SupplierCatalog } from "./productionPageData";
import { productionStageLabel } from "./productionPresentation";
import { handoff } from "./ProductionFeedback";
import { useReceiptDraftGuard } from "./useReceiptDraftGuard";
import { OrderPhotoPicker, ViewImageMulti } from "@/shared/components/order/OrderPhotos";
import styles from "./production.module.css";
import { SupplierPicker } from "./SupplierPicker";

type ReceiptKind = Parameters<typeof uploadProductionReceipt>[1];
type ReceiptProof = Extract<Awaited<ReturnType<typeof getProductionReceiptStatusAction>>, { success: true }>["data"][number];
type ReceiptStatus = { state: "loading" | "ready"; proofs: ReceiptProof[] } | { state: "error"; proofs: []; message: string };
export type ProductionOnlyAction =
  | "MARK_NO_STOCK"
  | "CREATE_CUT_ORDER"
  | "CONFIRM_SUPPLIER_ORDER"
  | "START_PULLING"
  | "RECEIPT_AND_CONFIRM"
  | "START_CUTTING"
  | "FINISH_CUTTING";

type Props = {
  detail: Omit<ProductionDetail, "history"> | null;
  canMarkNoStock?: boolean;
  orderId: number;
  orderVersion: number;
  supplierCatalog?: SupplierCatalog;
  onlyAction?: ProductionOnlyAction;
  requireReadbackOnUnknown?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onCompleted?: (message: string) => void;
};

const receiptKinds: readonly ReceiptKind[] = ["GOODS", "DELIVERY_NOTE"];
const receiptLabels: Record<ReceiptKind, string> = { GOODS: "Ảnh hàng hóa", DELIVERY_NOTE: "Ảnh phiếu giao hàng" };
const progressActions = [
  ["START_PULLING", "Xác nhận đang kéo hàng"],
  ["START_CUTTING", "Bắt đầu cắt"],
  ["FINISH_CUTTING", "Xác nhận đã cắt"],
] as const;

async function readProofs(current: Parameters<typeof uploadProductionReceipt>[0]): Promise<ReceiptStatus> {
  try {
    const result = await getProductionReceiptStatusAction(current);
    if (result.success) return { state: "ready", proofs: result.data };
    return { state: "error", proofs: [], message: result.error.message };
  } catch {
    // A failed read must never leave prior proof usable for confirmation.
    return { state: "error", proofs: [], message: "Không xác nhận được trạng thái chứng từ." };
  }
}

export function ProductionPanel(props: Props) {
  const [completed, setCompleted] = useState("");
  const router = useRouter();
  const active = props.detail?.case;
  const key = `${props.orderId}:${props.orderVersion}:${active?.caseId ?? "-"}:${active?.cycle ?? 0}:${active?.caseVersion ?? 0}:${props.detail?.allowedActions.join(",") ?? ""}`;
  return <>
    {completed && <p role="status" className={styles.alertSuccess}>{completed}</p>}
    <ProductionPanelBody key={key} {...props} onCompleted={props.onCompleted ?? ((message) => {
      setCompleted(message);
      router.refresh();
    })} />
  </>;
}

function ProductionPanelBody({
  detail,
  canMarkNoStock = false,
  orderId,
  orderVersion,
  supplierCatalog,
  onlyAction,
  requireReadbackOnUnknown = false,
  onDirtyChange,
  onCompleted,
}: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [needsReadback, setNeedsReadback] = useState(false);
  const [supplier, setSupplier] = useState(detail?.supplier ?? null);
  const [supplierName, setSupplierName] = useState("");
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const supplierTitleId = useId();
  const supplierFormId = useId();
  const [cutText, setCutText] = useState(detail?.cutOrderText ?? "");
  const [slaText, setSlaText] = useState(detail?.requestedSlaText ?? "");
  const canUpload = detail?.allowedActions.includes("UPLOAD_RECEIPT") ?? false;
  const canConfirm = detail?.allowedActions.includes("CONFIRM_WAREHOUSE_RECEIPT") ?? false;
  const [receipt, setReceipt] = useState<ReceiptStatus>({ state: canUpload ? "loading" : "ready", proofs: [] });
  const uploadInFlight = useRef(false);
  const [uploadingKind, setUploadingKind] = useState<ReceiptKind | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Partial<Record<ReceiptKind, string>>>({});
  const [pendingEvidence, setPendingEvidence] = useState<Partial<Record<ReceiptKind, string>>>({});
  const [discarding, setDiscarding] = useState<string | null>(null);
  const caseId = detail?.case?.caseId;
  const cycle = detail?.case?.cycle;
  const caseVersion = detail?.case?.caseVersion;
  const snapshot = useMemo(() => caseId && cycle !== undefined && caseVersion !== undefined
    ? { orderId, orderVersion, case: { caseId, cycle, caseVersion } }
    : null, [orderId, orderVersion, caseId, cycle, caseVersion]);

  useEffect(() => {
    if (!canUpload || !snapshot) return;
    let active = true;
    void readProofs(snapshot).then((result) => { if (active) setReceipt(result); });
    return () => { active = false; };
  }, [canUpload, snapshot]);

  const initialCutText = detail?.cutOrderText ?? "";
  const initialSlaText = detail?.requestedSlaText ?? "";
  const initialSupplierId = detail?.supplier?.id ?? "";
  const hasPendingUpload = receiptKinds.some((kind) => Boolean(pendingEvidence[kind]));
  useReceiptDraftGuard(hasPendingUpload || uploadingKind !== null || discarding !== null);
  const isDirty =
    cutText !== initialCutText ||
    slaText !== initialSlaText ||
    (supplier?.id ?? "") !== initialSupplierId ||
    supplierName.trim().length > 0 ||
    hasPendingUpload ||
    uploadingKind !== null ||
    discarding !== null;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const refreshProofs = async () => {
    if (!snapshot) return;
    setReceipt((current) => ({ state: "loading", proofs: current.proofs }));
    setReceipt(await readProofs(snapshot));
  };
  const selectedSupplier = supplier?.id ?? "";
  const receiptBusy = busy || receipt.state === "loading" || uploadingKind !== null || discarding !== null;
  const hasBothProofs = receipt.state === "ready" && receiptKinds.every((kind) => receipt.proofs.some((p) => p.kind === kind && p.status === "VERIFIED"));

  const run = (action: typeof progressActions[number][0] | "CREATE_CUT_ORDER" | "CONFIRM_SUPPLIER_ORDER") => {
    if (!detail?.allowedActions.includes(action) || busy) return;
    setError("");
    setNotice("");
    startTransition(async () => {
      const scope = { orderId: detail.orderId, orderVersion: detail.orderVersion, case: detail.case };
      if (action === "CONFIRM_SUPPLIER_ORDER" && !selectedSupplier) return;
      const payload = action === "CREATE_CUT_ORDER" ? { ...scope, action, cutOrderText: cutText, requestedSlaText: slaText }
        : action === "CONFIRM_SUPPLIER_ORDER" ? { ...scope, action, supplierId: selectedSupplier } : { ...scope, action };
      try {
        const result = await advanceProductionAction(payload);
        if (!result.success) { setError(result.error.message); return; }
        onCompleted?.(handoff[action]);
      } catch {
        if (requireReadbackOnUnknown) setNeedsReadback(true);
        else setError("Không thể cập nhật tiến độ. Hãy tải lại và thử lại.");
      }
    });
  };

  const createSupplier = () => {
    const name = supplierName.trim();
    if (!supplierCatalog?.canCreate || !name || busy) return;
    setError("");
    setNotice("");
    startTransition(async () => {
      try {
        const result = await createProductionSupplierAction({ name });
        if (!result.success) { setError(result.error.message); return; }
        setSupplier({ id: result.data.supplierId, name });
        setSupplierName("");
        setSupplierFormOpen(false);
        setNotice("Đã tạo và chọn nhà cung cấp. Chưa xác nhận đặt hàng.");
      } catch {
        if (requireReadbackOnUnknown) setNeedsReadback(true);
        else setError("Không tạo được nhà cung cấp. Hãy thử lại.");
      }
    });
  };

  const markNoStock = () => {
    if (!canMarkNoStock || busy) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await transitionOrderStatusCommand({ orderId, version: orderVersion, expectedOrderStatus: "CREATED", toStatus: "NO_STOCK" });
        if (!result.success) setError(result.error.message);
        else {
          onCompleted?.(handoff.MARK_NO_STOCK);
        }
      } catch {
        if (requireReadbackOnUnknown) setNeedsReadback(true);
        else setError("Không thể ghi nhận thiếu hàng. Hãy tải lại.");
      }
    });
  };

  const upload = async (kind: ReceiptKind, file?: File) => {
    const pendingId = pendingEvidence[kind];
    if (!snapshot || !canUpload || receiptBusy || uploadInFlight.current || receipt.state !== "ready") return;
    if (!file && !pendingId) return;
    uploadInFlight.current = true;
    setUploadErrors((previous) => ({ ...previous, [kind]: undefined }));
    setUploadingKind(kind);
    try {
      const result = pendingId
        ? await retryProductionReceiptVerification(snapshot, pendingId)
        : file && await uploadProductionReceipt(snapshot, kind, file);
      if (!result) return;
      setPendingEvidence((previous) => ({ ...previous, [kind]: result.pendingEvidenceId }));
      if (!result.success) {
        setUploadErrors((previous) => ({ ...previous, [kind]: result.error.message }));
        return;
      }
      await refreshProofs();
    } catch {
      setUploadErrors((previous) => ({ ...previous, [kind]: "Không thể hoàn tất lượt tải ảnh. Hãy thử lại." }));
    } finally {
      uploadInFlight.current = false;
      setUploadingKind(null);
    }
  };

  const confirmReceipt = () => {
    if (!snapshot || !canConfirm || !hasBothProofs || receiptBusy || uploadInFlight.current || hasPendingUpload) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await confirmProductionReceiptAction(snapshot);
        if (result.success) {
          onCompleted?.(handoff.RECEIPT_AND_CONFIRM);
          return;
        }
        setError(`${result.error.message} Nếu ảnh sai hoặc trùng, hãy bỏ ảnh đã chọn rồi tải ảnh thay thế.`);
      } catch {
        if (requireReadbackOnUnknown) {
          setNeedsReadback(true);
          return;
        }
        setError("Không thể xác nhận nhập kho. Hãy kiểm tra lại trạng thái chứng từ.");
      }
      await refreshProofs();
    });
  };

  const discard = async (evidenceId: string, pendingKind?: ReceiptKind) => {
    if (!snapshot || !canUpload || receiptBusy || uploadInFlight.current) {
      return orderResult.failure(orderErrors.invalidInput());
    }
    setDiscarding(evidenceId);
    setError("");
    try {
      const result = await discardProductionReceiptAction({ ...snapshot, evidenceId });
      if (!result.success) setError(`${result.error.message} Chưa xác nhận đã bỏ ảnh.`);
      else if (pendingKind) {
        setPendingEvidence((previous) => ({ ...previous, [pendingKind]: undefined }));
        setUploadErrors((previous) => ({ ...previous, [pendingKind]: undefined }));
      }
      return result;
    } catch {
      const failure = { code: "RECEIPT_DISCARD_UNCONFIRMED", message: "Chưa xác nhận đã bỏ ảnh; hãy kiểm tra lại trạng thái." };
      setError(failure.message);
      return orderResult.failure(failure);
    } finally {
      await refreshProofs();
      setDiscarding(null);
    }
  };

  if (needsReadback) return <p role="alert" className={styles.alertError}>
    Chưa xác nhận được kết quả lưu. Tải lại hồ sơ để kiểm tra trước khi thao tác tiếp.{" "}
    <button type="button" className={styles.inlineRetryBtn} onClick={() => window.location.reload()}>Tải lại hồ sơ</button>
  </p>;

  const messages = <>
    {error && <p role="alert" className={styles.alertError}>{error} <button type="button" className={styles.inlineRetryBtn} onClick={() => router.refresh()}>Cập nhật trang</button></p>}
    {notice && <p role="status" className={styles.alertSuccess}>{notice}</p>}
    {busy && <p role="status" className={styles.statusBanner}>Đang lưu…</p>}
  </>;
  if (!detail) return (
    <section aria-labelledby="production-title" className={styles.panel}>
      {!onlyAction && <h2 id="production-title" className={styles.panelTitle}>Tiến độ hàng thiếu</h2>}
      {canMarkNoStock && (!onlyAction || onlyAction === "MARK_NO_STOCK")
        ? <div className={styles.actionBar}><button type="button" className={styles.primaryBtn} disabled={busy} onClick={markNoStock}>Ghi nhận thiếu hàng</button></div>
        : <p className={styles.emptyNote}>Chưa có hồ sơ sản xuất đang hoạt động.</p>}
      {messages}
    </section>
  );
  const showSection = (target: ProductionOnlyAction) => !onlyAction || onlyAction === target;
  const stageClass = styles[`stage_${detail.stage}` as keyof typeof styles] ?? "";
  return <section aria-labelledby="production-title" className={styles.panel}>
    {!onlyAction && (
      <div className={styles.panelHeader}>
        <h2 id="production-title" className={styles.panelTitle}>Tiến độ hàng thiếu</h2>
        <div className={styles.stageSummaryRow}>
          <span className={`${styles.stagePill} ${stageClass}`}>{productionStageLabel[detail.stage]}</span>
          {detail.case && <span className={styles.cycleBadge}>Lượt {detail.case.cycle}</span>}
        </div>
      </div>
    )}
    {onlyAction && (
      <div className={styles.stageSummaryRow}>
        <span className={`${styles.stagePill} ${stageClass}`}>{productionStageLabel[detail.stage]}</span>
        {detail.case && <span className={styles.cycleBadge}>Lượt {detail.case.cycle}</span>}
      </div>
    )}
    {(detail.salesOrder || detail.cutOrderText || detail.requestedSlaText || detail.supplier) && (
      <div className={styles.infoGrid}>
        {detail.salesOrder && (
          <>
            <div className={styles.infoBox}>
              <span className={styles.infoLabel}>Khách hàng</span>
              <span className={styles.infoValue}>{detail.salesOrder.customerName}</span>
            </div>
            <div className={styles.infoBox}>
              <span className={styles.infoLabel}>Hạn SLA gốc (chỉ đọc)</span>
              <span className={styles.infoValue}>{new Date(detail.salesOrder.originalSlaDeadline).toLocaleString("vi-VN")}</span>
            </div>
          </>
        )}
        {detail.cutOrderText && (
          <div className={`${styles.infoBox} ${styles.infoBoxWide}`}>
            <span className={styles.infoLabel}>Lệnh cắt</span>
            <span className={`${styles.infoValue} ${styles.infoValuePre}`}>{detail.cutOrderText}</span>
          </div>
        )}
        {detail.requestedSlaText && (
          <div className={styles.infoBox}>
            <span className={styles.infoLabel}>Yêu cầu hạn</span>
            <span className={styles.infoValue}>{detail.requestedSlaText}</span>
          </div>
        )}
        {detail.supplier && (
          <div className={styles.infoBox}>
            <span className={styles.infoLabel}>Nhà cung cấp</span>
            <span className={styles.infoValue}>{detail.supplier.name}</span>
          </div>
        )}
      </div>
    )}
    {showSection("CREATE_CUT_ORDER") && detail.allowedActions.includes("CREATE_CUT_ORDER") && (
      <fieldset disabled={busy} className={styles.fieldset}>
        <legend className={styles.legend}>LỆNH CẮT</legend>
        <label className={styles.fieldLabel}>
          <span>Mã / quy cách / số lượng / đơn vị</span>
          <textarea className={styles.textarea} value={cutText} onChange={(e) => setCutText(e.target.value)} maxLength={10000} rows={4} />
        </label>
        <label className={styles.fieldLabel}>
          <span>Yêu cầu hạn SLA</span>
          <input className={styles.input} value={slaText} onChange={(e) => setSlaText(e.target.value)} maxLength={2000} />
        </label>
        <p className={styles.helperText}>Hạn yêu cầu không thay thế hạn giao gốc.</p>
        <div className={styles.actionBar}>
          <button type="button" className={styles.primaryBtn} disabled={!cutText.trim() || !slaText.trim()} onClick={() => run("CREATE_CUT_ORDER")}>Lập lệnh cắt</button>
        </div>
      </fieldset>
    )}
    {showSection("CONFIRM_SUPPLIER_ORDER") && detail.allowedActions.includes("CONFIRM_SUPPLIER_ORDER") && supplierCatalog && (
      <fieldset disabled={busy} className={styles.fieldset} aria-labelledby={supplierTitleId}>
        <legend className={`${styles.legend}${supplierCatalog.canCreate ? ` ${styles.supplierLegend}` : ""}`}>
          <span id={supplierTitleId}>Nhà cung cấp</span>
          {supplierCatalog.canCreate && (
            <button type="button" className={`${styles.primaryBtn} ${styles.supplierAddBtn}`} disabled={busy}
              aria-label="Thêm nhà cung cấp" aria-expanded={supplierFormOpen} aria-controls={supplierFormId}
              onClick={() => setSupplierFormOpen((open) => !open)}>
              <Plus size={16} aria-hidden="true" /> Thêm NCC
            </button>
          )}
        </legend>
        <SupplierPicker key={supplierCatalog.firstHref} catalog={supplierCatalog} selected={supplier} onSelect={setSupplier} createSupplier={createSupplier} name={supplierName} onName={setSupplierName} disabled={busy} creating={supplierFormOpen} createFormId={supplierFormId} />
        {supplierCatalog.state === "invalid" && <p role="alert" className={styles.alertError}>Tìm kiếm hoặc trang không hợp lệ. <Link href={supplierCatalog.firstHref}>Về trang đầu</Link></p>}
        {supplierCatalog.state === "error" && <p role="alert" className={styles.alertError}>Không tải được danh sách nhà cung cấp. <Link href={supplierCatalog.firstHref}>Thử tải lại</Link></p>}
        <div className={styles.actionBar}>
          <button type="button" className={styles.primaryBtn} disabled={!selectedSupplier} onClick={() => run("CONFIRM_SUPPLIER_ORDER")}>Xác nhận đã đặt NCC</button>
        </div>
      </fieldset>
    )}
    {showSection("RECEIPT_AND_CONFIRM") && canUpload && snapshot && (
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Chứng từ nhập kho</legend>
        {receiptKinds.map((kind) => {
          const proofs = receipt.proofs.filter((proof) => proof.kind === kind);
          const previews = proofs.flatMap(({ evidenceId, viewUrl }) => viewUrl ? [{ evidenceId, viewUrl }] : []);
          const unavailable = proofs.filter((proof) => !proof.viewUrl);
          return (
            <div key={kind} className={styles.proofCard}>
              <OrderPhotoPicker
                label={receiptLabels[kind]}
                accept={RECEIPT_MIME_TYPES.join(",")}
                disabled={Boolean(pendingEvidence[kind]) || receiptBusy || receipt.state !== "ready"}
                isUploading={uploadingKind === kind}
                onFilesSelected={(selected) => {
                  const [file] = selected;
                  if (selected.length !== 1 || !RECEIPT_MIME_TYPES.some((type) => type === file.type)) {
                    setUploadErrors((previous) => ({ ...previous, [kind]: "Chọn một ảnh JPEG, PNG hoặc WebP." }));
                    return;
                  }
                  void upload(kind, file);
                }}
              >
                <ViewImageMulti
                  filePaths={previews.map(({ viewUrl }) => viewUrl)}
                  thumbnailPaths={previews.map(({ viewUrl }) => viewUrl)}
                  photoIds={previews.map(({ evidenceId }) => evidenceId)}
                  deletePermission={!receiptBusy}
                  onDeletePhoto={discard}
                  onReload={refreshProofs}
                />
              </OrderPhotoPicker>
              {uploadingKind === kind && <p role="status" className={styles.statusBanner}>Đang tải {receiptLabels[kind].toLowerCase()}…</p>}
              {pendingEvidence[kind] && (
                <div className={styles.proofControls}>
                  <button type="button" className={styles.secondaryBtn} disabled={receiptBusy || receipt.state !== "ready"} onClick={() => upload(kind)}>
                    Thử lại
                  </button>
                  <button type="button" className={styles.dangerOutlineBtn} disabled={receiptBusy} onClick={() => discard(pendingEvidence[kind]!, kind)}>
                    Bỏ lượt tải
                  </button>
                </div>
              )}
              {uploadErrors[kind] && <p role="alert" className={styles.alertError}>{receiptLabels[kind]}: {uploadErrors[kind]}</p>}
              {unavailable.length > 0 && (
                <ul aria-label={`${receiptLabels[kind]} chưa xem được`} className={styles.proofList}>
                  {unavailable.map((proof) => (
                    <li key={proof.evidenceId} className={styles.proofListItem}>
                      <span>Chưa tải được ảnh xem trước</span>
                      <button type="button" className={styles.inlineRetryBtn} disabled={receiptBusy} onClick={refreshProofs}>
                        Tải lại
                      </button>
                      <button type="button" className={styles.dangerOutlineBtn} disabled={receiptBusy} onClick={() => discard(proof.evidenceId)}>
                        Bỏ ảnh này
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {receipt.state === "loading" && <p role="status" className={styles.statusBanner}>Đang tải trạng thái chứng từ…</p>}
        {receipt.state === "error" && <p role="alert" className={styles.alertError}>{receipt.message} <button type="button" className={styles.inlineRetryBtn} onClick={refreshProofs}>Đọc lại trạng thái</button></p>}
        {receipt.state === "ready" && !hasBothProofs && !hasPendingUpload && <p role="status" className={styles.statusBanner}>Cần tải ảnh hàng hóa và ảnh phiếu giao hàng.</p>}
        {canConfirm && (
          <div className={styles.actionBar}>
            <button type="button" className={styles.primaryBtn} disabled={receiptBusy || !hasBothProofs || hasPendingUpload} onClick={confirmReceipt}>Xác nhận đã nhập kho</button>
          </div>
        )}
      </fieldset>
    )}
    {progressActions.some(([action]) => showSection(action) && detail.allowedActions.includes(action)) && (
      <div className={styles.actionBar}>
        {progressActions.map(([action, label]) => showSection(action) && detail.allowedActions.includes(action) && (
          <button key={action} type="button" className={styles.primaryBtn} disabled={busy} onClick={() => run(action)}>{label}</button>
        ))}
      </div>
    )}
    {messages}
  </section>;
}
