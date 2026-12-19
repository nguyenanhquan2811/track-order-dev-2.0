"use client";
import { useState } from "react";
import Image from "next/image";
import { getDeliveryEpodProofAction } from "@/modules/orders/actions";
type Proof = { recipientName: string; recipientType: string; deliveredItems: unknown; signaturePng: string; capturedAt: string; actor: { name: string } };
export function DeliveryEpodProofPanel({ orderId }: { orderId: number }) {
  const [proof, setProof] = useState<Proof | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() { setBusy(true); setMessage(""); try { const result=await getDeliveryEpodProofAction({orderId}); if(!result.success){setMessage(result.error.message);return;} setProof(result.data as typeof proof); } catch { setMessage("Không thể tải bằng chứng."); } finally { setBusy(false); } }
  return <section aria-label="Bằng chứng ký nhận"><button type="button" disabled={busy} onClick={()=>void load()}>{busy?"Đang tải…":"Xem chữ ký điện tử"}</button>{message&&<p role="alert">{message}</p>}{proof&&<div><p>Người nhận: {proof.recipientName} · {proof.recipientType === "CUSTOMER" ? "Khách hàng" : "Người nhận thay"}</p><p>Ghi nhận lúc: {new Date(proof.capturedAt).toLocaleString("vi-VN")} · Nhân viên: {proof.actor.name}</p><ul>{(Array.isArray(proof.deliveredItems)?proof.deliveredItems:[]).map((v,i)=>{const row=v as {name?:string;quantity?:number;unit?:string};return <li key={i}>{row.name} · {row.quantity} {row.unit}</li>;})}</ul><Image unoptimized width={900} height={320} alt="Chữ ký người nhận" src={`data:image/png;base64,${proof.signaturePng}`} style={{maxWidth:"100%",height:"auto",maxHeight:280,border:"1px solid #cbd5e1"}}/></div>}</section>;
}
