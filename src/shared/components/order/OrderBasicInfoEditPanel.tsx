// "use client";

// import { useState, useTransition } from "react";
// import { useRouter } from "next/navigation";
// import { OrderType, OrderDelivery, PaymentStatus } from "@prisma/client";
// import { updateOrderBasicInfoAction } from "@/modules/orders/actions";
// import { PERMISSIONS } from "@/permissions/registry";
// import { hasPermission } from "@/permissions/guards";
// import styles from "@/shared/components/order/detail.module.css";

// // ============================================================
// // Types
// // ============================================================

// interface EditPanelProps {
//     orderId: number;
//     permissions: string[];
//     // current values
//     customerName: string;
//     orderType: string;
//     orderDelivery: string;
//     paymentStatus: PaymentStatus;
//     salesNote: string | null;
// }

// const paymentLabels: Record<PaymentStatus, string> = {
//     PAID: "Đã thanh toán",
//     PAY_LATER: "Thanh toán sau",
//     NOT_CONFIRMED: "Chưa chốt",
//     DEBT: "Công nợ",
// };

// // ============================================================
// // Sub-component: inline edit wrapper for a single field
// // ============================================================

// function InlineEditField({
//     label,
//     displayValue,
//     canEdit,
//     onSave,
//     renderInput,
//     isPending,
// }: {
//     label: string;
//     displayValue: React.ReactNode;
//     canEdit: boolean;
//     onSave: (value: string) => void;
//     renderInput: (value: string, onChange: (v: string) => void) => React.ReactNode;
//     isPending: boolean;
// }) {
//     const [editing, setEditing] = useState(false);
//     const [draft, setDraft] = useState<string>("");

//     function handleEdit() {
//         setEditing(true);
//     }

//     function handleCancel() {
//         setEditing(false);
//     }

//     async function handleSave() {
//         await onSave(draft);
//         setEditing(false);
//     }

//     return (
//         <div className={styles.infoGroup}>
//             <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", justifyContent: "space-between" }}>
//                 <span className={styles.label}>{label}</span>
//                 {canEdit && !editing && (
//                     <button
//                         onClick={handleEdit}
//                         style={editBtnStyle}
//                         title={`Chỉnh sửa ${label}`}
//                         disabled={isPending}
//                     >
//                         ✏️
//                     </button>
//                 )}
//             </div>

//             {editing ? (
//                 <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
//                     {renderInput(draft, setDraft)}
//                     <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.15rem" }}>
//                         <button onClick={handleSave} style={saveBtnStyle} disabled={isPending}>
//                             {isPending ? "..." : "Lưu"}
//                         </button>
//                         <button onClick={handleCancel} style={cancelBtnStyle} disabled={isPending}>
//                             Hủy
//                         </button>
//                     </div>
//                 </div>
//             ) : (
//                 <span className={styles.value}>{displayValue}</span>
//             )}
//         </div>
//     );
// }

// // ============================================================
// // Main export: OrderBasicInfoEditPanel
// // ============================================================

// export default function OrderBasicInfoEditPanel({
//     orderId,
//     permissions,
//     customerName: initCustomerName,
//     orderType: initOrderType,
//     orderDelivery: initOrderDelivery,
//     paymentStatus: initPaymentStatus,
//     salesNote: initSalesNote,
// }: EditPanelProps) {
//     const router = useRouter();
//     const [isPending, startTransition] = useTransition();
//     const [error, setError] = useState<string | null>(null);
//     const [success, setSuccess] = useState<string | null>(null);

//     const canUpdateInfo = hasPermission(permissions, PERMISSIONS.ORDER.UPDATE_INFOR);
//     const canUpdatePayment = hasPermission(permissions, PERMISSIONS.PAYMENT.UPDATE);

//     async function save(patch: Partial<{
//         customerName: string;
//         orderType: OrderType;
//         orderDelivery: OrderDelivery;
//         paymentStatus: PaymentStatus;
//         salesNote: string | null;
//     }>) {
//         setError(null);
//         setSuccess(null);
//         startTransition(async () => {
//             const result = await updateOrderBasicInfoAction({ orderId, ...patch });
//             if (!result.success) {
//                 setError(result.error ?? "Đã xảy ra lỗi.");
//             } else {
//                 setSuccess("Đã cập nhật thành công.");
//                 setTimeout(() => setSuccess(null), 3000);
//                 router.refresh();
//             }
//         });
//     }

//     return (
//         <>
//             {/* Toast notifications */}
//             {error && (
//                 <div style={toastStyle("error")}>⚠ {error}</div>
//             )}
//             {success && (
//                 <div style={toastStyle("success")}>✓ {success}</div>
//             )}

//             {/* Khách hàng */}
//             <InlineEditField
//                 label="Khách hàng"
//                 canEdit={canUpdateInfo}
//                 isPending={isPending}
//                 displayValue={
//                     <span style={{ fontSize: "1.1rem", color: "var(--color-primary)" }}>
//                         {initCustomerName}
//                     </span>
//                 }
//                 renderInput={(val, setVal) => (
//                     <input
//                         type="text"
//                         defaultValue={initCustomerName}
//                         onChange={e => setVal(e.target.value)}
//                         className={styles.input}
//                         style={inputStyle}
//                         placeholder="Tên khách hàng"
//                         autoFocus
//                     />
//                 )}
//                 onSave={async (val) => {
//                     const trimmed = val.trim() || initCustomerName;
//                     await save({ customerName: trimmed });
//                 }}
//             />

//             {/* Loại đơn hàng */}
//             <InlineEditField
//                 label="Loại đơn hàng"
//                 canEdit={canUpdateInfo}
//                 isPending={isPending}
//                 displayValue={initOrderType === "URGENT" ? "⚡ Gấp (SLA 2 giờ)" : "📦 Bình thường (SLA 4 giờ)"}
//                 renderInput={(_val, setVal) => (
//                     <select
//                         defaultValue={initOrderType}
//                         onChange={e => setVal(e.target.value)}
//                         className={styles.select}
//                         style={inputStyle}
//                     >
//                         <option value="NORMAL">📦 Bình thường (SLA 4 giờ)</option>
//                         <option value="URGENT">⚡ Gấp (SLA 2 giờ)</option>
//                     </select>
//                 )}
//                 onSave={async (val) => {
//                     await save({ orderType: (val || initOrderType) as OrderType });
//                 }}
//             />

//             {/* Phương thức nhận hàng */}
//             <InlineEditField
//                 label="Phương thức nhận hàng"
//                 canEdit={canUpdateInfo}
//                 isPending={isPending}
//                 displayValue={initOrderDelivery === "SELF_PICKUP" ? "🏠 Khách tự đến lấy" : "🚚 Nhà máy vận chuyển"}
//                 renderInput={(_val, setVal) => (
//                     <select
//                         defaultValue={initOrderDelivery}
//                         onChange={e => setVal(e.target.value)}
//                         className={styles.select}
//                         style={inputStyle}
//                     >
//                         <option value="DELIVERY">🚚 Nhà máy vận chuyển</option>
//                         <option value="SELF_PICKUP">🏠 Khách tự đến lấy</option>
//                     </select>
//                 )}
//                 onSave={async (val) => {
//                     await save({ orderDelivery: (val || initOrderDelivery) as OrderDelivery });
//                 }}
//             />

//             {/* Trạng thái thanh toán */}
//             <InlineEditField
//                 label="Trạng thái thanh toán"
//                 canEdit={canUpdatePayment}
//                 isPending={isPending}
//                 displayValue={paymentLabels[initPaymentStatus]}
//                 renderInput={(_val, setVal) => (
//                     <select
//                         defaultValue={initPaymentStatus}
//                         onChange={e => setVal(e.target.value)}
//                         className={styles.select}
//                         style={inputStyle}
//                     >
//                         <option value="NOT_CONFIRMED">Chưa chốt</option>
//                         <option value="PAY_LATER">Thanh toán sau</option>
//                         <option value="PAID">Đã thanh toán</option>
//                         <option value="DEBT">Công nợ</option>
//                     </select>
//                 )}
//                 onSave={async (val) => {
//                     await save({ paymentStatus: (val || initPaymentStatus) as PaymentStatus });
//                 }}
//             />

//             {/* Ghi chú bán hàng */}
//             <InlineEditField
//                 label="Ghi chú bán hàng"
//                 canEdit={canUpdateInfo}
//                 isPending={isPending}
//                 displayValue={
//                     <span style={{ fontStyle: "italic" }}>{initSalesNote || "(Không có)"}</span>
//                 }
//                 renderInput={(val, setVal) => (
//                     <textarea
//                         defaultValue={initSalesNote ?? ""}
//                         onChange={e => setVal(e.target.value)}
//                         rows={3}
//                         className={styles.textarea}
//                         style={{ ...inputStyle, minHeight: "60px", resize: "vertical" }}
//                         placeholder="Ghi chú bán hàng..."
//                     />
//                 )}
//                 onSave={async (val) => {
//                     await save({ salesNote: val.trim() || null });
//                 }}
//             />
//         </>
//     );
// }

// // ============================================================
// // Styles
// // ============================================================

// const editBtnStyle: React.CSSProperties = {
//     background: "none",
//     border: "none",
//     cursor: "pointer",
//     fontSize: "0.75rem",
//     padding: "0.1rem 0.3rem",
//     borderRadius: "0.25rem",
//     opacity: 0.6,
//     transition: "opacity 0.15s",
//     lineHeight: 1,
//     flexShrink: 0,
// };

// const saveBtnStyle: React.CSSProperties = {
//     fontSize: "0.75rem",
//     fontWeight: 600,
//     padding: "0.2rem 0.65rem",
//     background: "var(--color-primary)",
//     color: "#fff",
//     border: "none",
//     borderRadius: "0.3rem",
//     cursor: "pointer",
// };

// const cancelBtnStyle: React.CSSProperties = {
//     fontSize: "0.75rem",
//     fontWeight: 600,
//     padding: "0.2rem 0.65rem",
//     background: "transparent",
//     color: "var(--color-muted)",
//     border: "1px solid var(--color-border)",
//     borderRadius: "0.3rem",
//     cursor: "pointer",
// };

// const inputStyle: React.CSSProperties = {
//     padding: "0.35rem 0.5rem",
//     fontSize: "0.85rem",
//     width: "100%",
//     boxSizing: "border-box",
// };

// function toastStyle(type: "error" | "success"): React.CSSProperties {
//     return {
//         fontSize: "0.82rem",
//         fontWeight: 500,
//         padding: "0.45rem 0.75rem",
//         borderRadius: "0.35rem",
//         marginBottom: "0.75rem",
//         background: type === "error" ? "rgba(220,38,38,0.1)" : "rgba(22,163,74,0.1)",
//         color: type === "error" ? "#dc2626" : "#16a34a",
//         border: `1px solid ${type === "error" ? "#fca5a5" : "#86efac"}`,
//     };
// }
