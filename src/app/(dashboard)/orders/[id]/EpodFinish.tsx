"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { OrderStatus } from "@prisma/client";
import { transitionOrderStatusCommand } from "@/modules/orders/actions";
import styles from "./orderDetailUx.module.css";

type Item = { name: string; quantity: string; unit: string };
export function EpodFinish(props: {
  orderId: number; orderCode: string; customerName: string; address: string;
  version: number; blocked?: boolean; hasAfterPhoto: boolean; hasReceiptPhoto: boolean;
  afterPhoto: ReactNode; receiptPhoto: ReactNode; onSuccess: (version: number) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [recipientName, setRecipientName] = useState("");
  const [recipientType, setRecipientType] = useState<"CUSTOMER" | "REPRESENTATIVE">("CUSTOMER");
  const [items, setItems] = useState<Item[]>([{ name: "", quantity: "", unit: "" }]);
  const [signed, setSigned] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [proofKind, setProofKind] = useState<"signature" | "paper">("signature");
  const handedOver = acknowledged && !confirmed;
  function open() {
    if (!confirmed) setProofKind("signature");
    dialogRef.current?.showModal();
  }
  function invalidate() {
    setError("");
    setConfirmed(false);
    setAcknowledged(false);
    resetSignature();
  }
  function pos(e: PointerEvent<HTMLCanvasElement>) { const r=e.currentTarget.getBoundingClientRect(); return { x:(e.clientX-r.left)*e.currentTarget.width/r.width, y:(e.clientY-r.top)*e.currentTarget.height/r.height }; }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (!ready || !e.isPrimary || confirmed) return;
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
  }
  async function finalize() {
    if (busy || props.blocked || !valid || (proofKind === "signature" && (!confirmed || !acknowledged))) return;
    setError(""); setBusy(true);
    const normalized=items.map(i=>({name:i.name.trim(),quantity:Number(i.quantity),unit:i.unit.trim()}));
    try {
      const result=proofKind === "paper"
        ? await transitionOrderStatusCommand({orderId:props.orderId,toStatus:OrderStatus.DELIVERED,version:props.version})
        : await transitionOrderStatusCommand({orderId:props.orderId,toStatus:OrderStatus.DELIVERED,version:props.version,epod:{recipientName:recipientName.trim(),recipientType,items:normalized,signatureDataUrl:canvasRef.current?.toDataURL("image/png")} });
      if(!result.success){setError(result.error.message);return;}
      dialogRef.current?.close();
      invalidate();
      props.onSuccess(result.data.version);
    } catch { setError("Chưa xác nhận được kết quả mạng. Nội dung vẫn được giữ; thử lại để gửi lại yêu cầu."); }
    finally { setBusy(false); }
  }
  const ready = !props.blocked && !!recipientName.trim() && items.every(i =>
    i.name.trim() && i.name.trim().length <= 120 && i.unit.trim() && i.unit.trim().length <= 32 && Number(i.quantity) > 0 && Number(i.quantity) <= 100000);
  const valid = props.hasAfterPhoto && (proofKind === "paper" ? props.hasReceiptPhoto : ready && signed && confirmed);
  return <>
    <button className={styles.primaryBtn} type="button" disabled={props.blocked} onClick={open}>{confirmed ? "Tiếp tục chụp ảnh giao hàng" : "Xác nhận giao hàng"}</button>
    <dialog ref={dialogRef} aria-labelledby="epod-title" className="epod-dialog" onCancel={event => { if (busy || handedOver) event.preventDefault(); }}>
      <header><h2 id="epod-title">{confirmed || proofKind === "paper" ? "Ảnh giao hàng" : "Ký nhận hàng"} · {props.orderCode}</h2>
        {!handedOver && <button type="button" disabled={busy} onClick={()=>dialogRef.current?.close()}>Đóng</button>}
      </header>
      <main>
        <section aria-label="Thông tin đơn an toàn"><h3>Thông tin giao hàng</h3><p>Mã đơn: {props.orderCode}</p><p>Khách hàng: {props.customerName}</p><p>Địa chỉ: {props.address}</p></section>
        {!handedOver && !confirmed && <div role="group" aria-label="Loại bằng chứng"><button type="button" disabled={busy} aria-pressed={proofKind === "signature"} onClick={()=>{setProofKind("signature");invalidate();}}>Ký trực tiếp</button><button type="button" disabled={busy} aria-pressed={proofKind === "paper"} onClick={()=>{setProofKind("paper");invalidate();}}>Phiếu giấy</button></div>}
        {proofKind === "paper" ? <>
          {props.receiptPhoto}
          {props.afterPhoto}
          <p>{valid ? "Đã có ảnh phiếu giấy và ảnh sau giao." : "Cần tải ảnh phiếu giấy và ảnh sau giao trước."}</p>
          <button type="button" disabled={!valid || busy || props.blocked} onClick={() => void finalize()}>Xác nhận đã giao bằng phiếu giấy</button>
        </> : <>
          {!handedOver && !confirmed ? <>
          <label>Người nhận<input value={recipientName} maxLength={120} onChange={e=>{setRecipientName(e.target.value);invalidate();}} /></label>
          <label>Loại người nhận<select value={recipientType} onChange={e=>{setRecipientType(e.target.value as typeof recipientType);invalidate();}}><option value="CUSTOMER">Khách hàng</option><option value="REPRESENTATIVE">Người nhận thay</option></select></label>
          <h3>Hàng hóa thực nhận</h3>{items.map((item,index)=><fieldset key={index}><legend>Mặt hàng {index+1}</legend><label>Tên hàng<input value={item.name} onChange={e=>{setItems(v=>v.map((x,i)=>i===index?{...x,name:e.target.value}:x));invalidate();}} /></label><label>Số lượng<input type="number" min="0.001" step="any" value={item.quantity} onChange={e=>{setItems(v=>v.map((x,i)=>i===index?{...x,quantity:e.target.value}:x));invalidate();}} /></label><label>Đơn vị<input value={item.unit} onChange={e=>{setItems(v=>v.map((x,i)=>i===index?{...x,unit:e.target.value}:x));invalidate();}} /></label>{items.length>1&&<button type="button" onClick={()=>{setItems(v=>v.filter((_,i)=>i!==index));invalidate();}}>Xóa mặt hàng</button>}</fieldset>)}
          {items.length<30&&<button type="button" onClick={()=>{setItems(v=>[...v,{name:"",quantity:"",unit:""}]);invalidate();}}>Thêm mặt hàng</button>}
          </> : <section>
            <h3>Người nhận: {recipientName}</h3>
            <p>{recipientType === "CUSTOMER" ? "Khách hàng" : "Người nhận thay"}</p>
            <ul>{items.map((item, index) => <li key={index}>{item.name} · {Number(item.quantity)} {item.unit}</li>)}</ul>
          </section>}
          {!confirmed && <label><input type="checkbox" disabled={!ready} checked={acknowledged} onChange={e=>setAcknowledged(e.target.checked)} /> Tôi xác nhận các thông tin trên đúng với hàng hóa đã nhận.</label>}
          {!confirmed && <p>{ready ? "Ký vào khung bên dưới" : "Điền người nhận và hàng hóa để ký."}</p>}
          <canvas hidden={confirmed} aria-disabled={!ready} ref={canvasRef} width={900} height={320} aria-label="Vùng ký" style={{width:"100%",height:"auto",border:"2px solid #64748b",touchAction:"none",background:"white"}} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}/>
          {!confirmed && <>
            <button type="button" onClick={resetSignature}>Ký lại</button>
            <button type="button" className="confirm" disabled={!ready || !signed || !acknowledged} onClick={() => { end(); setConfirmed(true); dialogRef.current?.scrollTo(0, 0); }}>Xác nhận ký nhận</button>
            {handedOver && <button type="button" onClick={invalidate}>Trả máy để sửa thông tin</button>}
          </>}
        </>}
        {confirmed && <section aria-label="Xác nhận của khách"><h3>Đã ký nhận. Vui lòng trả máy cho nhân viên.</h3>
          {props.afterPhoto}
          <button type="button" disabled={busy || props.blocked} onClick={invalidate}>Quay lại chỉnh sửa</button>
          <button type="button" disabled={busy || !valid} onClick={()=>void finalize()}>{busy?"Đang lưu…":"Nhân viên chốt giao hàng"}</button>
        </section>}
        {error&&<p role="alert">{error}</p>}
      </main>
    </dialog>
    <style jsx>{`
      .epod-dialog {width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;border:0;padding:0;overflow:auto;background:#f8fafc;color:#172033;overscroll-behavior:contain}
      .epod-dialog::backdrop {background:#111827}
      header {position:sticky;top:0;background:white;display:flex;justify-content:space-between;align-items:center;padding:.75rem 1rem;border-bottom:1px solid #cbd5e1;z-index:1}
      h2,h3 {font-size:1.05rem;margin:.25rem 0}
      main {max-width:760px;margin:auto;padding:1rem 1rem calc(1rem + env(safe-area-inset-bottom));display:grid;grid-template-columns:minmax(0,1fr);gap:.8rem;overflow-wrap:anywhere}
      section,fieldset {min-width:0;padding:.85rem;background:white;border:1px solid #dbe4ea;border-radius:12px}
      label {display:grid;gap:.35rem;margin:.5rem 0}
      input:not([type=checkbox]),select {width:100%;min-width:0;box-sizing:border-box;padding:.65rem;border:1px solid #94a3b8;border-radius:8px;font-size:16px}
      input[type=checkbox] {width:22px;height:22px}
      canvas {min-width:0;box-sizing:border-box;border-radius:10px}
      button {min-height:44px;padding:.6rem .9rem;margin:.2rem;border-radius:9px;background:#e2e8f0;color:#172033;font-weight:600}
      button[aria-pressed=true],button.confirm,main > button:not(:disabled):last-of-type:not(.confirm ~ button),section button:last-child {background:#087459;color:white}
      button:disabled {opacity:.5}
      [role=alert] {color:#b91c1c}
    `}</style>
  </>;
}
