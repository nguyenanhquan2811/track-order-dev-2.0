"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { advanceProductionAction, createProductionSupplierAction } from "@/modules/orders/productionActions";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import { confirmProductionReceiptAction, discardProductionReceiptAction, getProductionReceiptStatusAction } from "@/modules/orders/productionReceiptActions";
import { retryProductionReceiptVerification, uploadProductionReceipt, type ReceiptUploadPhase } from "@/modules/orders/client/uploadProductionReceipt";
import type { ProductionDetail } from "@/modules/orders/productionQueries";
import type { SupplierCatalog } from "./productionPageData";
import { productionStageLabel } from "./productionPresentation";
import { handoff } from "./ProductionFeedback";
import { useReceiptDraftGuard } from "./useReceiptDraftGuard";
import { OrderPhotoInput } from "@/shared/components/order/OrderPhotos";
import styles from "./production.module.css";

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
const phaseLabels: Record<ReceiptUploadPhase, string> = { issuing: "Đang chuẩn bị tải…", uploading: "Đang tải ảnh…", verifying: "Máy chủ đang xác minh…" };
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
  const [supplier, setSupplier] = useState(detail?.supplier?.id ?? "");
  const [supplierName, setSupplierName] = useState("");
  const [createdSupplier, setCreatedSupplier] = useState<{ id: string; name: string } | null>(null);
  const [cutText, setCutText] = useState(detail?.cutOrderText ?? "");
  const [slaText, setSlaText] = useState(detail?.requestedSlaText ?? "");
  const canUpload = detail?.allowedActions.includes("UPLOAD_RECEIPT") ?? false;
  const canConfirm = detail?.allowedActions.includes("CONFIRM_WAREHOUSE_RECEIPT") ?? false;
  const fileInputs = useRef<Partial<Record<ReceiptKind, HTMLInputElement | null>>>({});
  const [files, setFiles] = useState<Record<ReceiptKind, File | null>>({ GOODS: null, DELIVERY_NOTE: null });
  const [receipt, setReceipt] = useState<ReceiptStatus>({ state: canUpload ? "loading" : "ready", proofs: [] });
  const [uploading, setUploading] = useState<{ kind: ReceiptKind; phase: ReceiptUploadPhase } | null>(null);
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
  const hasDraft = receiptKinds.some((kind) => Boolean(files[kind] || pendingEvidence[kind]));
  useReceiptDraftGuard(hasDraft || uploading !== null || discarding !== null);
  const isDirty =
    cutText !== initialCutText ||
    slaText !== initialSlaText ||
    supplier !== initialSupplierId ||
    supplierName.trim().length > 0 ||
    hasDraft ||
    uploading !== null ||
    discarding !== null;

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  const refreshProofs = async () => {
    if (!snapshot) return;
    setReceipt({ state: "loading", proofs: [] });
    setReceipt(await readProofs(snapshot));
  };
  const catalogItems = supplierCatalog?.items ?? [];
  const suppliers = createdSupplier && !catalogItems.some(({ id }) => id === createdSupplier.id)
    ? [createdSupplier, ...catalogItems] : catalogItems;
  const selectedSupplier = suppliers.some(({ id }) => id === supplier) ? supplier : "";
  const receiptBusy = busy || receipt.state === "loading" || uploading !== null || discarding !== null;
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
        setCreatedSupplier({ id: result.data.supplierId, name });
        setSupplier(result.data.supplierId);
        setSupplierName("");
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

  const upload = async (kind: ReceiptKind) => {
    const file = files[kind];
    const pendingId = pendingEvidence[kind];
    if (!snapshot || (!file && !pendingId) || !canUpload || receiptBusy || receipt.state !== "ready") return;
    setUploadErrors((previous) => ({ ...previous, [kind]: undefined }));
    setUploading({ kind, phase: pendingId ? "verifying" : "issuing" });
    try {
      const result = pendingId
        ? await retryProductionReceiptVerification(snapshot, pendingId)
        : file && await uploadProductionReceipt(snapshot, kind, file, (phase) => setUploading({ kind, phase }));
      if (!result) return;
      setPendingEvidence((previous) => ({ ...previous, [kind]: result.pendingEvidenceId }));
      if (!result.success) {
        setUploadErrors((previous) => ({ ...previous, [kind]: result.error.message }));
        return;
      }
      const input = fileInputs.current[kind];
      if (input) input.value = "";
      setFiles((previous) => ({ ...previous, [kind]: null }));
      await refreshProofs();
    } catch {
      setUploadErrors((previous) => ({ ...previous, [kind]: "Không xác minh được ảnh. Hãy thử lại." }));
    } finally {
      setUploading(null);
    }
  };

  const confirmReceipt = () => {
    if (!snapshot || !canConfirm || !hasBothProofs || receiptBusy || hasDraft) return;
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
    if (!snapshot || !canUpload || receiptBusy) return;
    setDiscarding(evidenceId);
    setError("");
    try {
      const result = await discardProductionReceiptAction({ ...snapshot, evidenceId });
      if (!result.success) setError(`${result.error.message} Chưa xác nhận đã bỏ ảnh.`);
      else if (pendingKind) {
        const input = fileInputs.current[pendingKind];
        if (input) input.value = "";
        setFiles((previous) => ({ ...previous, [pendingKind]: null }));
        setPendingEvidence((previous) => ({ ...previous, [pendingKind]: undefined }));
        setUploadErrors((previous) => ({ ...previous, [pendingKind]: undefined }));
      }
    } catch {
      setError("Chưa xác nhận đã bỏ ảnh; hãy kiểm tra lại trạng thái.");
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
      <fieldset disabled={busy} className={styles.fieldset}>
        <legend className={styles.legend}>Nhà cung cấp</legend>
        {supplierCatalog.state !== "denied" && (
          <form method="get" action={supplierCatalog.pathname} key={supplierCatalog.search} className={styles.inlineRow}>
            {supplierCatalog.view && <input type="hidden" name="view" value={supplierCatalog.view} />}
            {supplierCatalog.task && <input type="hidden" name="task" value={supplierCatalog.task} />}
            {supplierCatalog.returnTo && <input type="hidden" name="returnTo" value={supplierCatalog.returnTo} />}
            <label className={`${styles.fieldLabel} ${styles.inlineGrow}`}>
              <span>Tìm nhà cung cấp</span>
              <input className={styles.input} type="search" name="ncc" defaultValue={supplierCatalog.search} maxLength={100} placeholder="Nhập tên nhà cung cấp..." />
            </label>
            <button type="submit" className={styles.secondaryBtn}>Tìm</button>
          </form>
        )}
        {supplierCatalog.state === "denied" && <p className={styles.emptyNote}>Bạn không có quyền xem danh sách nhà cung cấp.</p>}
        {supplierCatalog.state === "invalid" && <p role="alert" className={styles.alertError}>Tìm kiếm hoặc trang không hợp lệ. <Link href={supplierCatalog.firstHref}>Về trang đầu</Link></p>}
        {supplierCatalog.state === "error" && <p role="alert" className={styles.alertError}>Không tải được danh sách nhà cung cấp. <Link href={supplierCatalog.firstHref}>Thử tải lại</Link></p>}
        {supplierCatalog.state === "ready" && catalogItems.length === 0 && <p className={styles.emptyNote}>Không tìm thấy nhà cung cấp phù hợp.</p>}
        {suppliers.length > 0 && (
          <label className={styles.fieldLabel}>
            <span>Chọn nhà cung cấp</span>
            <select className={styles.select} value={selectedSupplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">— Chọn nhà cung cấp —</option>
              {suppliers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        {(supplierCatalog.pageChanged || supplierCatalog.nextHref) && (
          <nav aria-label="Phân trang nhà cung cấp" className={styles.subPagination}>
            {supplierCatalog.pageChanged && <Link href={supplierCatalog.firstHref}>Về trang đầu</Link>}
            {supplierCatalog.nextHref && <Link href={supplierCatalog.nextHref}>Nhà cung cấp trang sau</Link>}
          </nav>
        )}
        {supplierCatalog.canCreate && (
          <div className={styles.inlineRow}>
            <label className={`${styles.fieldLabel} ${styles.inlineGrow}`}>
              <span>Tên nhà cung cấp mới</span>
              <input className={styles.input} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="Nhập tên nhà cung cấp mới..." />
            </label>
            <button type="button" className={styles.secondaryBtn} disabled={!supplierName.trim()} onClick={createSupplier}>Tạo nhà cung cấp</button>
          </div>
        )}
        <div className={styles.actionBar}>
          <button type="button" className={styles.primaryBtn} disabled={!selectedSupplier} onClick={() => run("CONFIRM_SUPPLIER_ORDER")}>Xác nhận đã đặt NCC</button>
        </div>
      </fieldset>
    )}
    {showSection("RECEIPT_AND_CONFIRM") && canUpload && snapshot && (
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Chứng từ nhập kho</legend>
        {receiptKinds.map((kind) => (
          <div key={kind} className={styles.proofCard}>
            <div className={styles.fieldLabel}>
              <label htmlFor={`receipt-${kind}`} className={styles.proofTitle}>{receiptLabels[kind]}</label>
              <div className={styles.proofControls}>
                <OrderPhotoInput id={`receipt-${kind}`} accept="image/jpeg,image/png,image/webp" className={styles.fileInput} disabled={Boolean(pendingEvidence[kind]) || receiptBusy || receipt.state !== "ready"}
                  ref={(el) => { fileInputs.current[kind] = el; }}
                  onChange={(e) => {
                    const chosen = e.target.files?.[0] ?? null;
                    setFiles((previous) => ({ ...previous, [kind]: chosen }));
                    setUploadErrors((previous) => ({ ...previous, [kind]: undefined }));
                  }} />
                <button type="button" aria-label={`${pendingEvidence[kind] ? "Kiểm lại ảnh" : "Tải lên và xác minh"}: ${receiptLabels[kind]}`} className={styles.secondaryBtn} disabled={(!files[kind] && !pendingEvidence[kind]) || receiptBusy || receipt.state !== "ready"} onClick={() => upload(kind)}>
                  {pendingEvidence[kind] ? "Kiểm lại ảnh" : "Tải lên và xác minh"}
                </button>
                {pendingEvidence[kind] && <button type="button" className={styles.dangerOutlineBtn} disabled={receiptBusy} onClick={() => discard(pendingEvidence[kind]!, kind)}>
                  Bỏ lượt tải này
                </button>}
              </div>
                {files[kind] && !pendingEvidence[kind] && <button type="button" className={styles.inlineRetryBtn} disabled={receiptBusy} onClick={() => {
                  const input = fileInputs.current[kind];
                  if (input) input.value = "";
                  setFiles(previous => ({ ...previous, [kind]: null }));
                  setUploadErrors(previous => ({ ...previous, [kind]: undefined }));
                }}>Bỏ ảnh nháp</button>}
            </div>
            {uploading?.kind === kind && <p role="status" className={styles.statusBanner}>{receiptLabels[kind]}: {phaseLabels[uploading.phase]}</p>}
            {uploadErrors[kind] && <p role="alert" className={styles.alertError}>{receiptLabels[kind]}: {uploadErrors[kind]}</p>}
            <ul aria-label={`${receiptLabels[kind]} đã xác minh`} className={styles.proofList}>
              {receipt.proofs.filter((proof) => proof.kind === kind && proof.status === "VERIFIED").map((proof, index) => (
                <li key={proof.evidenceId} className={styles.proofListItem}>
                  <span>Đã xác minh · {index + 1}</span>
                  <button type="button" className={styles.dangerOutlineBtn} aria-label={`Bỏ ${receiptLabels[kind].toLowerCase()} ${index + 1}`} disabled={receiptBusy} onClick={() => discard(proof.evidenceId)}>
                    {discarding === proof.evidenceId ? "Đang bỏ…" : "Bỏ ảnh này"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {receipt.state === "loading" && <p role="status" className={styles.statusBanner}>Đang tải trạng thái chứng từ…</p>}
        {receipt.state === "error" && <p role="alert" className={styles.alertError}>{receipt.message} <button type="button" className={styles.inlineRetryBtn} onClick={refreshProofs}>Đọc lại trạng thái</button></p>}
        {receipt.state === "ready" && !hasBothProofs && !hasDraft && <p role="status" className={styles.statusBanner}>Cần ảnh hàng hóa và ảnh phiếu giao hàng đã xác minh.</p>}
        {canConfirm && (
          <div className={styles.actionBar}>
            {hasDraft && <p role="status">Xác minh hoặc bỏ ảnh nháp trước khi nhập kho.</p>}
            <button type="button" className={styles.primaryBtn} disabled={receiptBusy || !hasBothProofs || hasDraft} onClick={confirmReceipt}>Xác nhận đã nhập kho</button>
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
