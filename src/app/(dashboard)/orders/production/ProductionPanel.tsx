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

type ReceiptKind = Parameters<typeof uploadProductionReceipt>[1];
type ReceiptProof = Extract<Awaited<ReturnType<typeof getProductionReceiptStatusAction>>, { success: true }>["data"][number];
type ReceiptStatus = { state: "loading" | "ready"; proofs: ReceiptProof[] } | { state: "error"; proofs: []; message: string };
type Props = {
  detail: Omit<ProductionDetail, "history"> | null;
  canMarkNoStock?: boolean;
  orderId: number;
  orderVersion: number;
  supplierCatalog?: SupplierCatalog;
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
  const active = props.detail?.case;
  const key = `${props.orderId}:${props.orderVersion}:${active?.caseId ?? "-"}:${active?.cycle ?? 0}:${active?.caseVersion ?? 0}:${props.detail?.allowedActions.join(",") ?? ""}`;
  return <ProductionPanelBody key={key} {...props} />;
}

function ProductionPanelBody({ detail, canMarkNoStock = false, orderId, orderVersion, supplierCatalog }: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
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
        setNotice("Đã cập nhật tiến độ.");
        router.refresh();
      } catch {
        setError("Không thể cập nhật tiến độ. Hãy tải lại và thử lại.");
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
        setError("Không tạo được nhà cung cấp. Hãy thử lại.");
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
        else router.refresh();
      } catch {
        setError("Không thể ghi nhận thiếu hàng. Hãy tải lại.");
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
    if (!snapshot || !canConfirm || !hasBothProofs || receiptBusy) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await confirmProductionReceiptAction(snapshot);
        if (result.success) { router.refresh(); return; }
        setError(`${result.error.message} Nếu ảnh sai hoặc trùng, hãy bỏ ảnh đã chọn rồi tải ảnh thay thế.`);
      } catch {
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

  const messages = <>
    {error && <p role="alert">{error} <button type="button" onClick={() => router.refresh()}>Cập nhật trang</button></p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">Đang lưu…</p>}
  </>;
  if (!detail) return (
    <section aria-labelledby="production-title">
      <h2 id="production-title">Tiến độ hàng thiếu</h2>
      {canMarkNoStock ? <button type="button" disabled={busy} onClick={markNoStock}>Ghi nhận thiếu hàng</button> : <p>Chưa có hồ sơ sản xuất đang hoạt động.</p>}
      {messages}
    </section>
  );
  return <section aria-labelledby="production-title">
    <h2 id="production-title">Tiến độ hàng thiếu</h2>
    <p><strong>{productionStageLabel[detail.stage]}</strong>{detail.case && ` · Lượt ${detail.case.cycle}`}</p>
    {detail.salesOrder && <p>Khách hàng: {detail.salesOrder.customerName}<br/>Hạn SLA gốc (chỉ đọc): {new Date(detail.salesOrder.originalSlaDeadline).toLocaleString("vi-VN")}</p>}
    {detail.cutOrderText && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}><strong>Lệnh cắt:</strong> {detail.cutOrderText}</p>}
    {detail.requestedSlaText && <p><strong>Yêu cầu hạn:</strong> {detail.requestedSlaText}</p>}
    {detail.supplier && <p>Nhà cung cấp: {detail.supplier.name}</p>}
    {detail.allowedActions.includes("CREATE_CUT_ORDER") && (
      <fieldset disabled={busy} style={{ minInlineSize: 0 }}>
        <legend>LỆNH CẮT</legend>
        <label>Mã / quy cách / số lượng / đơn vị <textarea value={cutText} onChange={(e) => setCutText(e.target.value)} rows={4} /></label>{" "}
        <label>Yêu cầu hạn SLA <input value={slaText} onChange={(e) => setSlaText(e.target.value)} /></label>{" "}
        <button type="button" disabled={!cutText.trim() || !slaText.trim()} onClick={() => run("CREATE_CUT_ORDER")}>Lập lệnh cắt</button>
      </fieldset>
    )}
    {detail.allowedActions.includes("CONFIRM_SUPPLIER_ORDER") && supplierCatalog && (
      <fieldset disabled={busy} style={{ minInlineSize: 0 }}>
        <legend>Nhà cung cấp</legend>
        {supplierCatalog.state !== "denied" && (
          <form method="get" action={supplierCatalog.pathname} key={supplierCatalog.search}>
            {supplierCatalog.returnTo && <input type="hidden" name="returnTo" value={supplierCatalog.returnTo} />}
            <label>Tìm nhà cung cấp <input type="search" name="ncc" defaultValue={supplierCatalog.search} maxLength={100} /></label>{" "}
            <button type="submit">Tìm</button>
          </form>
        )}
        {supplierCatalog.state === "denied" && <p>Bạn không có quyền xem danh sách nhà cung cấp.</p>}
        {supplierCatalog.state === "invalid" && <p role="alert">Tìm kiếm hoặc trang không hợp lệ. <Link href={supplierCatalog.firstHref}>Về trang đầu</Link></p>}
        {supplierCatalog.state === "error" && <p role="alert">Không tải được danh sách nhà cung cấp. <Link href={supplierCatalog.firstHref}>Thử tải lại</Link></p>}
        {supplierCatalog.state === "ready" && catalogItems.length === 0 && <p>Không tìm thấy nhà cung cấp phù hợp.</p>}
        {suppliers.length > 0 && (
          <label>Chọn nhà cung cấp{" "}
            <select value={selectedSupplier} onChange={(e) => setSupplier(e.target.value)} style={{ maxWidth: "100%" }}>
              <option value="">— Chọn nhà cung cấp —</option>
              {suppliers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        {(supplierCatalog.pageChanged || supplierCatalog.nextHref) && (
          <nav aria-label="Phân trang nhà cung cấp">
            {supplierCatalog.pageChanged && <Link href={supplierCatalog.firstHref}>Về trang đầu</Link>}{" "}
            {supplierCatalog.nextHref && <Link href={supplierCatalog.nextHref}>Nhà cung cấp trang sau</Link>}
          </nav>
        )}
        {supplierCatalog.canCreate && <p>
          <label>Tên nhà cung cấp mới <input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} /></label>{" "}
          <button type="button" disabled={!supplierName.trim()} onClick={createSupplier}>Tạo nhà cung cấp</button>
        </p>}
        <button type="button" disabled={!selectedSupplier} onClick={() => run("CONFIRM_SUPPLIER_ORDER")}>Xác nhận đã đặt NCC</button>
      </fieldset>
    )}
    {canUpload && snapshot && (
      <fieldset style={{ minInlineSize: 0 }}>
        <legend>Chứng từ nhập kho</legend>
        {receiptKinds.map((kind) => (
          <div key={kind}>
            <label>{receiptLabels[kind]}{" "}
              <input type="file" accept="image/jpeg,image/png,image/webp" style={{ maxWidth: "100%" }} disabled={Boolean(pendingEvidence[kind]) || receiptBusy || receipt.state !== "ready"}
                ref={(el) => { fileInputs.current[kind] = el; }}
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  setFiles((previous) => ({ ...previous, [kind]: chosen }));
                  setUploadErrors((previous) => ({ ...previous, [kind]: undefined }));
                }} />
            </label>{" "}
            <button type="button" disabled={(!files[kind] && !pendingEvidence[kind]) || receiptBusy || receipt.state !== "ready"} onClick={() => upload(kind)}>
              {pendingEvidence[kind] ? "Kiểm lại ảnh" : "Tải lên và xác minh"}
            </button>
            {pendingEvidence[kind] && <button type="button" disabled={receiptBusy} onClick={() => discard(pendingEvidence[kind]!, kind)}>
              Bỏ lượt tải này
            </button>}
            {uploading?.kind === kind && <p role="status">{receiptLabels[kind]}: {phaseLabels[uploading.phase]}</p>}
            {uploadErrors[kind] && <p role="alert">{receiptLabels[kind]}: {uploadErrors[kind]}</p>}
            <ul aria-label={`${receiptLabels[kind]} đã xác minh`}>
              {receipt.proofs.filter((proof) => proof.kind === kind && proof.status === "VERIFIED").map((proof, index) => (
                <li key={proof.evidenceId}>
                  Đã xác minh · {index + 1}{" "}
                  <button type="button" aria-label={`Bỏ ${receiptLabels[kind].toLowerCase()} ${index + 1}`} disabled={receiptBusy} onClick={() => discard(proof.evidenceId)}>
                    {discarding === proof.evidenceId ? "Đang bỏ…" : "Bỏ ảnh này"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {receipt.state === "loading" && <p role="status">Đang tải trạng thái chứng từ…</p>}
        {receipt.state === "error" && <p role="alert">{receipt.message} <button type="button" onClick={refreshProofs}>Đọc lại trạng thái</button></p>}
        {receipt.state === "ready" && !hasBothProofs && <p role="status">Cần ảnh hàng hóa và ảnh phiếu giao hàng đã xác minh.</p>}
        {canConfirm && <button type="button" disabled={receiptBusy || !hasBothProofs} onClick={confirmReceipt}>Xác nhận đã nhập kho</button>}
      </fieldset>
    )}
    {progressActions.map(([action, label]) => detail.allowedActions.includes(action) && (
      <button key={action} type="button" disabled={busy} onClick={() => run(action)}>{label}</button>
    ))}
    {messages}
  </section>;
}
