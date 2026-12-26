"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { OrderStatus } from "@prisma/client";
import {
  saveDeliveryEpodSignatureAction,
  transitionOrderStatusCommand,
} from "@/modules/orders/actions";
import { useLoadingScope } from "@/shared/context/LoadingContext";
import {
  fetchAndCacheEpodProof,
  getCachedEpodProof,
  invalidateEpodProofCache,
  setCachedEpodProof,
} from "./epodProofCache";
import ui from "./EpodFinish.module.css";

export function EpodFinish(props: {
  orderId: number; orderCode: string; customerName: string; address: string;
  version: number; blocked?: boolean; hasAfterPhoto: boolean; hasReceiptPhoto: boolean;
  afterPhoto: ReactNode; receiptPhoto: ReactNode; onSuccess: (version: number) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onExit: () => void;
}) {
  const { onDirtyChange, orderId, customerName } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const initialCacheRef = useRef(getCachedEpodProof(orderId));
  const initialFound = initialCacheRef.current?.status === "found" ? initialCacheRef.current.proof : null;
  const [recipientName, setRecipientName] = useState(
    () => initialFound ? (initialFound.recipientName || customerName) : "",
  );
  const [recipientType, setRecipientType] = useState<"CUSTOMER" | "REPRESENTATIVE">(
    () => initialFound?.recipientType === "REPRESENTATIVE" ? "REPRESENTATIVE" : "CUSTOMER",
  );
  const [signed, setSigned] = useState(() => Boolean(initialFound));
  const [confirmed, setConfirmed] = useState(() => Boolean(initialFound));
  const [checkingSaved, setCheckingSaved] = useState(() => initialCacheRef.current === null);
  const [signatureDataUrl, setSignatureDataUrl] = useState(
    () => initialFound ? `data:image/png;base64,${initialFound.signaturePng}` : "",
  );
  const [busy, setBusy] = useState(false);
  useLoadingScope(busy, "Đang lưu chữ ký…");
  const [error, setError] = useState("");
  const [proofKind, setProofKind] = useState<"signature" | "paper">("signature");
  const paper = proofKind === "paper";
  const photoStep = confirmed || paper;
  const dirty = signed || !!recipientName.trim();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    let active = true;
    function drawToCanvas(dataUrl: string) {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      const img = new Image();
      img.onload = () => {
        if (!active) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = dataUrl;
    }

    const cached = initialCacheRef.current;
    if (cached !== null) {
      if (cached.status === "found") {
        drawToCanvas(`data:image/png;base64,${cached.proof.signaturePng}`);
      }
      return () => { active = false; };
    }

    async function loadSavedSignature() {
      try {
        const entry = await fetchAndCacheEpodProof(orderId);
        if (!active || entry.status !== "found") return;
        const dataUrl = `data:image/png;base64,${entry.proof.signaturePng}`;
        setSignatureDataUrl(dataUrl);
        setRecipientName(entry.proof.recipientName || customerName);
        setRecipientType(entry.proof.recipientType === "REPRESENTATIVE" ? "REPRESENTATIVE" : "CUSTOMER");
        setSigned(true);
        setConfirmed(true);
        drawToCanvas(dataUrl);
      } finally {
        if (active) setCheckingSaved(false);
      }
    }
    void loadSavedSignature();
    return () => { active = false; };
  }, [orderId, customerName]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  function back() {
    if (busy || props.blocked) return;
    setError("");
    if (photoStep) {
      setProofKind("signature");
      setConfirmed(false);
      return;
    }
    if (dirty && !window.confirm("Bỏ thông tin ký nhận chưa lưu và quay về đơn hàng?")) return;
    onDirtyChange?.(false);
    dialogRef.current?.close();
    props.onExit();
  }
  function pos(e: PointerEvent<HTMLCanvasElement>) {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    // In portrait the signing surface is rotated clockwise, not the bitmap.
    return window.matchMedia("(orientation: portrait)").matches
      ? { x: y * canvas.width, y: (1 - x) * canvas.height }
      : { x: x * canvas.width, y: y * canvas.height };
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (props.blocked || !e.isPrimary || photoStep) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const c = e.currentTarget.getContext("2d");
    if (!c) return;
    const p = pos(e);
    c.beginPath();
    c.moveTo(p.x, p.y);
    drawing.current = true;
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !e.isPrimary) return;
    e.preventDefault();
    const c = e.currentTarget.getContext("2d");
    if (!c) return;
    const p = pos(e);
    c.lineWidth = 4;
    c.lineCap = "round";
    c.strokeStyle = "#111827";
    c.lineTo(p.x, p.y);
    c.stroke();
    setSigned(true);
  }
  function end() { drawing.current=false; }
  function resetSignature() {
    end();
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setSigned(false);
    setSignatureDataUrl("");
  }
  function reSign() {
    if (busy || props.blocked) return;
    setError("");
    resetSignature();
    setProofKind("signature");
    setConfirmed(false);
  }
  function confirmSignature() {
    end();
    setError("");
    const dataUrl = canvasRef.current?.toDataURL("image/png") ?? "";
    setSignatureDataUrl(dataUrl);
    setConfirmed(true);
    dialogRef.current?.scrollTo(0, 0);
  }
  async function saveDraftAndExit() {
    if (busy || props.blocked) return;
    const dataUrl = signatureDataUrl || canvasRef.current?.toDataURL("image/png") || "";
    if (!dataUrl) return;
    const finalRecipientName = recipientName.trim() || props.customerName;
    setError("");
    setBusy(true);
    try {
      const result = await saveDeliveryEpodSignatureAction({
        orderId,
        recipientName: finalRecipientName,
        recipientType,
        signatureDataUrl: dataUrl,
      });
      if (!result.success) {
        setError(result.error.message);
        return;
      }
      setRecipientName(result.data.recipientName);
      setSignatureDataUrl(dataUrl);
      const rawBase64 = dataUrl.replace(/^data:image\/png;base64,/, "");
      const existingCached = getCachedEpodProof(orderId);
      setCachedEpodProof(orderId, {
        orderCode: props.orderCode,
        recipientName: result.data.recipientName,
        recipientType,
        deliveredItems: existingCached?.status === "found" ? existingCached.proof.deliveredItems : [],
        signaturePng: rawBase64,
        capturedAt: result.data.capturedAt,
        actor: existingCached?.status === "found" ? existingCached.proof.actor : { name: "" },
      });
      window.dispatchEvent(new CustomEvent("epod-signature-saved", { detail: { orderId } }));
      onDirtyChange?.(false);
      dialogRef.current?.close();
      props.onExit();
    } catch {
      setError("Không thể lưu chữ ký lên máy chủ. Vui lòng thử lại.");
    } finally {
      setBusy(false);
    }
  }
  async function finalize() {
    if (busy || props.blocked || !valid) return;
    setError(""); setBusy(true);
    try {
      const result = await transitionOrderStatusCommand({
        orderId: props.orderId, toStatus: OrderStatus.DELIVERED, version: props.version,
        epod: paper ? undefined : {
          recipientName: recipientName.trim(), recipientType,
          signatureDataUrl: signatureDataUrl || canvasRef.current?.toDataURL("image/png"),
        },
      });
      if(!result.success){setError(result.error.message);return;}
      invalidateEpodProofCache(orderId);
      dialogRef.current?.close();
      onDirtyChange?.(false);
      props.onSuccess(result.data.version);
    } catch { setError("Chưa xác nhận được kết quả mạng. Nội dung vẫn được giữ; thử lại để gửi lại yêu cầu."); }
    finally { setBusy(false); }
  }
  const valid = props.hasAfterPhoto && (paper ? props.hasReceiptPhoto : signed && confirmed && !!recipientName.trim());
  return (
    <dialog ref={dialogRef} data-epod aria-label={photoStep ? "Ảnh giao hàng" : "Ký nhận hàng"}
      className={`${ui.dialog} ${!photoStep && !checkingSaved ? ui.signing : ""}`}
      onCancel={event => { event.preventDefault(); back(); }}>
      {checkingSaved && !photoStep && (
        <div className={ui.checking}>
          <p>Đang kiểm tra chữ ký đã lưu…</p>
        </div>
      )}
      <div className={ui.landscape} hidden={photoStep || checkingSaved}>
        <canvas ref={canvasRef} width={1200} height={480} aria-label="Vùng ký"
          onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
        <div className={ui.top}>
          <button type="button" aria-label="Quay về đơn hàng" onClick={back}>←</button>
          <span>Ký nhận · {props.orderCode}</span>
          {!signed && <button type="button" onClick={() => setProofKind("paper")}>Phiếu giấy</button>}
        </div>
        {!signed && <span className={ui.hint}>Ký tại đây</span>}
        <div className={ui.controls}>
          <button type="button" className={ui.confirm} disabled={!signed || props.blocked} onClick={confirmSignature}>Xác nhận</button>
          <button type="button" disabled={!signed} onClick={resetSignature}>Ký lại</button>
        </div>
      </div>
      {photoStep && <>
      <header className={ui.row}>
        <button type="button" disabled={busy || props.blocked} onClick={confirmed ? reSign : back}>
          {confirmed ? "Ký lại" : "← Quay lại"}
        </button>
        <h2>Ảnh giao hàng</h2>
        {confirmed ? (
          <button
            type="button"
            className={ui.saveBtn}
            disabled={busy || props.blocked || !signatureDataUrl}
            onClick={() => void saveDraftAndExit()}
          >
            {busy ? "Đang lưu…" : "Lưu"}
          </button>
        ) : (
          <span className={ui.headerSpacer} aria-hidden="true" />
        )}
      </header>
      <div className={ui.body}>
        <div className={ui.row}>
          <div><strong>{props.customerName}</strong><p>{props.address}</p></div>
          {confirmed && <strong>✓ Đã ký</strong>}
        </div>
        {confirmed && (
          <div className={ui.recipient}>
            <label>Người nhận<input disabled={busy} placeholder="Họ và tên" value={recipientName} maxLength={120} onChange={e => setRecipientName(e.target.value)} /></label>
            <label>Vai trò<select disabled={busy} value={recipientType} onChange={e => setRecipientType(e.target.value as typeof recipientType)}>
              <option value="CUSTOMER">Khách hàng</option><option value="REPRESENTATIVE">Nhận thay</option>
            </select></label>
          </div>
        )}
        {paper ? (
          <>
            {props.receiptPhoto}
            {props.afterPhoto}
          </>
        ) : (
          <>
            {props.afterPhoto}
            <div className={ui.optionalReceipt}>
              <p>Tùy chọn khi đã ký nhận (không bắt buộc)</p>
              {props.receiptPhoto}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        <button type="button" disabled={busy || props.blocked || !valid} onClick={() => void finalize()}>
          {busy ? "Đang lưu…" : "Hoàn tất giao hàng"}
        </button>
      </footer>
      </>}
    </dialog>
  );
}
