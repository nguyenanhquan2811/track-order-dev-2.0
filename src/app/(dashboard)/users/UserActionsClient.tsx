// "use client";

// import { useRef, useState, useTransition } from "react";
// import styles from "./page.module.css";
// import {
//     toggleUserActiveAction,
//     deleteUserAction,
//     createUserAction,
//     editUserDetailsAction,
// } from "@/modules/users/actions";
// import type { UserWithRole, RoleOption } from "@/modules/users/types";
// import { hasPermission } from "@/permissions/guards";
// import { PERMISSIONS } from "@/permissions/registry";


// export function EditUserDetails({
//     user,
//     name,
//     role,
//     email,
//     phone,
// }: {
//     user: UserWithRole,
//     name: string,
//     role: string,
//     email: string,
//     phone: string,
// }) {
//     // check permision
//     const canUpdate = hasPermission(session?.user?.permissions, PERMISSIONS.USER.UPDATE);
//     const canDelete = hasPermission(session?.user?.permissions, PERMISSIONS.USER.DELETE);
//     const canReset = hasPermission(session?.user?.permissions, PERMISSIONS.USER.RESET_PASSWORD);


//     const [pending, startTransition] = useTransition();
//     const formRef = useRef<HTMLFormElement>(null);
//     const [isEditing, setIsEditing] = useState(false);

//     // function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
//     //     e.preventDefault();
//     //     const formData = new FormData(e.currentTarget);
//     //     startTransition(async () => {
//     //         await editUserAction(formData);
//     //     });
//     // }

//     return (
//         <form onSubmit={handleSubmit} ref={formRef}>
//             <div>
//                 <label>Họ và tên</label>
//                 <input type="text" name="name" value={name} />
//             </div>
//             <div>
//                 <input type="hidden" name="userId" value={user.id} />
//                 <select
//                     name="roleId"
//                     defaultValue={user.role?.id?.toString() ?? ""}
//                     onChange={handleChange}
//                     disabled={pending}
//                     className={styles.roleSelect}
//                 >
//                     <option value="">— Chưa có role —</option>
//                     {roles.map((r) => (
//                         <option key={r.id} value={r.id}>
//                             {r.name}
//                         </option>
//                     ))}
//                 </select>
//             </div>
//             <div>
//                 <label>Số điện thoại</label>
//                 <input type="text" name="phone" value={phone} />
//             </div>
//             <div>
//                 {canReset && <ResetPasswordButton user={user} />}
//                 {canUpdate && <AssignRoleSelect user={user} roles={roles} />}
//                 {canUpdate && <ToggleActiveButton user={user} />}
//             </div>
//             <div>
//                 <button type="button" onClick={() => setIsEditing(false)}>Huỷ</button>
//             </div>
//             <div>
//                 <button type="submit">Lưu thay đổi</button>
//             </div>
//         </form>
//     )
// }

// // ─── Toggle Active Button ─────────────────────────────────────────────────────

// export function ToggleActiveButton({ user }: { user: UserWithRole }) {
//     const [pending, startTransition] = useTransition();

//     function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
//         e.preventDefault();
//         const formData = new FormData(e.currentTarget);
//         startTransition(async () => {
//             await toggleUserActiveAction(formData);
//         });
//     }

//     return (
//         <form onSubmit={handleSubmit} style={{ display: "inline" }}>
//             <input type="hidden" name="userId" value={user.id} />
//             <button
//                 type="submit"
//                 disabled={pending}
//                 className={`${styles.btnIcon} ${user.isActive ? styles.btnToggleOn : styles.btnToggleOff}`}
//                 title={user.isActive ? "Khoá tài khoản" : "Mở tài khoản"}
//             >
//                 {pending ? "..." : user.isActive ? "✓ Hoạt động" : "✗ Bị khoá"}
//             </button>
//         </form>
//     );
// }

// // ─── Assign Role Select ───────────────────────────────────────────────────────

// export function AssignRoleSelect({
//     user,
//     roles,
// }: {
//     user: UserWithRole;
//     roles: RoleOption[];
// }) {
//     const [pending, startTransition] = useTransition();
//     const formRef = useRef<HTMLFormElement>(null);

//     function handleChange() {
//         if (!formRef.current) return;
//         const formData = new FormData(formRef.current);
//         startTransition(async () => {
//             await assignRoleAction(formData);
//         });
//     }

//     return (
//         <form ref={formRef} style={{ display: "inline" }}>
//             <input type="hidden" name="userId" value={user.id} />
//             <select
//                 name="roleId"
//                 defaultValue={user.role?.id?.toString() ?? ""}
//                 onChange={handleChange}
//                 disabled={pending}
//                 className={styles.roleSelect}
//             >
//                 <option value="">— Chưa có role —</option>
//                 {roles.map((r) => (
//                     <option key={r.id} value={r.id}>
//                         {r.name}
//                     </option>
//                 ))}
//             </select>
//         </form>
//     );
// }

// // ─── Reset Password Modal ─────────────────────────────────────────────────────

// export function ResetPasswordButton({ user }: { user: UserWithRole }) {
//     const [open, setOpen] = useState(false);
//     const [pending, startTransition] = useTransition();
//     const [error, setError] = useState("");
//     const [success, setSuccess] = useState(false);

//     function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
//         e.preventDefault();
//         setError("");
//         setSuccess(false);
//         const formData = new FormData(e.currentTarget);
//         startTransition(async () => {
//             const res = await resetPasswordAction(formData);
//             if (res.success) {
//                 setSuccess(true);
//                 setTimeout(() => setOpen(false), 1200);
//             } else {
//                 setError(res.error ?? "Lỗi không xác định.");
//             }
//         });
//     }

//     return (
//         <>
//             <button
//                 className={`${styles.btnIcon} ${styles.btnReset}`}
//                 onClick={() => { setOpen(true); setError(""); setSuccess(false); }}
//                 title="Reset mật khẩu"
//             >
//                 🔑 Reset MK
//             </button>

//             {open && (
//                 <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
//                     <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
//                         <h2 className={styles.modalTitle}>Reset mật khẩu</h2>
//                         <p className={styles.modalSubtitle}>
//                             Đang đặt lại mật khẩu cho: <strong>{user.name}</strong>
//                         </p>
//                         <form onSubmit={handleSubmit}>
//                             <input type="hidden" name="userId" value={user.id} />
//                             <div className={styles.formGroup}>
//                                 <label className={styles.formLabel} htmlFor={`pwd-${user.id}`}>
//                                     Mật khẩu mới
//                                 </label>
//                                 <input
//                                     id={`pwd-${user.id}`}
//                                     type="password"
//                                     name="newPassword"
//                                     placeholder="Nhập mật khẩu mới (tối thiểu 6 ký tự)"
//                                     className={styles.formInput}
//                                     minLength={6}
//                                     required
//                                     autoFocus
//                                 />
//                             </div>
//                             {error && <p className={styles.errorMsg}>{error}</p>}
//                             {success && <p className={styles.successMsg}>✓ Đã cập nhật mật khẩu!</p>}
//                             <div className={styles.modalActions}>
//                                 <button
//                                     type="button"
//                                     className={styles.btnSecondary}
//                                     onClick={() => setOpen(false)}
//                                 >
//                                     Hủy
//                                 </button>
//                                 <button
//                                     type="submit"
//                                     className={styles.btnPrimary}
//                                     disabled={pending}
//                                 >
//                                     {pending ? "Đang lưu..." : "Cập nhật"}
//                                 </button>
//                             </div>
//                         </form>
//                     </div>
//                 </div>
//             )}
//         </>
//     );
// }

// // ─── Delete User Button ───────────────────────────────────────────────────────

// export function DeleteUserButton({ user }: { user: UserWithRole }) {
//     const [open, setOpen] = useState(false);
//     const [pending, startTransition] = useTransition();
//     const [error, setError] = useState("");

//     function handleDelete() {
//         setError("");
//         const formData = new FormData();
//         formData.set("userId", String(user.id));
//         startTransition(async () => {
//             const res = await deleteUserAction(formData);
//             if (res.success) {
//                 setOpen(false);
//             } else {
//                 setError(res.error ?? "Lỗi không xác định.");
//             }
//         });
//     }

//     return (
//         <>
//             <button
//                 className={`${styles.btnIcon} ${styles.btnDelete}`}
//                 onClick={() => { setOpen(true); setError(""); }}
//                 title="Xóa người dùng"
//             >
//                 🗑 Xóa
//             </button>

//             {open && (
//                 <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
//                     <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
//                         <h2 className={styles.modalTitle}>Xác nhận xóa người dùng</h2>
//                         <p className={styles.modalSubtitle}>
//                             Bạn sắp xóa tài khoản <strong>{user.name}</strong>{" "}
//                             ({user.phone_number}). Hành động này không thể hoàn tác.
//                         </p>
//                         <div className={styles.warnBox}>
//                             ⚠️ Nếu người dùng này đang liên kết với đơn hàng, hệ thống sẽ từ chối xóa.
//                         </div>
//                         {error && <p className={styles.errorMsg}>{error}</p>}
//                         <div className={styles.modalActions}>
//                             <button
//                                 type="button"
//                                 className={styles.btnSecondary}
//                                 onClick={() => setOpen(false)}
//                             >
//                                 Hủy
//                             </button>
//                             <button
//                                 type="button"
//                                 className={styles.btnDanger}
//                                 onClick={handleDelete}
//                                 disabled={pending}
//                             >
//                                 {pending ? "Đang xóa..." : "Xóa tài khoản"}
//                             </button>
//                         </div>
//                     </div>
//                 </div>
//             )}
//         </>
//     );
// }

// // ─── Create User Modal ────────────────────────────────────────────────────────

// export function CreateUserButton({ roles }: { roles: RoleOption[] }) {
//     const [open, setOpen] = useState(false);
//     const [pending, startTransition] = useTransition();
//     const [error, setError] = useState("");
//     const [success, setSuccess] = useState(false);
//     const formRef = useRef<HTMLFormElement>(null);

//     function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
//         e.preventDefault();
//         setError("");
//         setSuccess(false);
//         const formData = new FormData(e.currentTarget);
//         startTransition(async () => {
//             const res = await createUserAction(formData);
//             if (res.success) {
//                 setSuccess(true);
//                 formRef.current?.reset();
//                 setTimeout(() => { setOpen(false); setSuccess(false); }, 1200);
//             } else {
//                 setError(res.error ?? "Lỗi không xác định.");
//             }
//         });
//     }

//     return (
//         <>
//             <button
//                 className={styles.createBtn}
//                 onClick={() => { setOpen(true); setError(""); setSuccess(false); }}
//             >
//                 + Tạo người dùng
//             </button>

//             {open && (
//                 <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
//                     <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
//                         <h2 className={styles.modalTitle}>Tạo người dùng mới</h2>
//                         <p className={styles.modalSubtitle}>
//                             Tài khoản sẽ được tạo với trạng thái <strong>Chưa kích hoạt</strong>.
//                         </p>
//                         <form ref={formRef} onSubmit={handleSubmit}>
//                             <div className={styles.formGroup}>
//                                 <label className={styles.formLabel} htmlFor="create-name">
//                                     Họ tên *
//                                 </label>
//                                 <input
//                                     id="create-name"
//                                     type="text"
//                                     name="name"
//                                     placeholder="Nguyễn Văn A"
//                                     className={styles.formInput}
//                                     required
//                                     autoFocus
//                                 />
//                             </div>
//                             <div className={styles.formGroup}>
//                                 <label className={styles.formLabel} htmlFor="create-phone">
//                                     Số điện thoại *
//                                 </label>
//                                 <input
//                                     id="create-phone"
//                                     type="tel"
//                                     name="phone_number"
//                                     placeholder="0901234567"
//                                     className={styles.formInput}
//                                     required
//                                 />
//                             </div>
//                             <div className={styles.formGroup}>
//                                 <label className={styles.formLabel} htmlFor="create-password">
//                                     Mật khẩu *
//                                 </label>
//                                 <input
//                                     id="create-password"
//                                     type="password"
//                                     name="password"
//                                     placeholder="Tối thiểu 6 ký tự"
//                                     className={styles.formInput}
//                                     minLength={6}
//                                     required
//                                 />
//                             </div>
//                             <div className={styles.formGroup}>
//                                 <label className={styles.formLabel} htmlFor="create-role">
//                                     Role (tùy chọn)
//                                 </label>
//                                 <select
//                                     id="create-role"
//                                     name="roleId"
//                                     className={styles.formSelect}
//                                     defaultValue=""
//                                 >
//                                     <option value="">— Chưa gán role —</option>
//                                     {roles.map((r) => (
//                                         <option key={r.id} value={r.id}>
//                                             {r.name}
//                                         </option>
//                                     ))}
//                                 </select>
//                             </div>
//                             {error && <p className={styles.errorMsg}>{error}</p>}
//                             {success && <p className={styles.successMsg}>✓ Đã tạo tài khoản thành công!</p>}
//                             <div className={styles.modalActions}>
//                                 <button
//                                     type="button"
//                                     className={styles.btnSecondary}
//                                     onClick={() => setOpen(false)}
//                                 >
//                                     Hủy
//                                 </button>
//                                 <button
//                                     type="submit"
//                                     className={styles.btnPrimary}
//                                     disabled={pending}
//                                 >
//                                     {pending ? "Đang tạo..." : "Tạo tài khoản"}
//                                 </button>
//                             </div>
//                         </form>
//                     </div>
//                 </div>
//             )}
//         </>
//     );
// }
