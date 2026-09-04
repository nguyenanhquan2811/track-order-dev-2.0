"use client";

import { useRef, useState, useTransition } from "react";
import styles from "./page.module.css";
import {
    createUserCommand,
    deleteUserCommand,
    toggleActiveAction,
    updateUserFromEditorAction,
} from "@/modules/users/actions";
import type { UserWithRole, RoleOption } from "@/modules/users/types";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { TrashIcon } from "lucide-react";
import { PASSWORD_MIN_LENGTH } from "@/modules/users/passwordPolicy";
import { Portal } from "@/shared/components/Portal";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { Modal } from "@/shared/components/Modal";

// Edit detail info user
export function EditUserDetails({
    actorId,
    permissions,
    user,
    roles,
}: {
    actorId: number;
    permissions: string[];
    user: UserWithRole;
    roles: RoleOption[];
}) {
    // check permision
    const isSelf = actorId === user.id;
    const canUpdate = hasPermission(permissions, PERMISSIONS.USER.UPDATE);
    const canDelete = !isSelf && hasPermission(permissions, PERMISSIONS.USER.DELETE);
    const canResetPassword = hasPermission(permissions, PERMISSIONS.USER.RESET_PASSWORD);

    const [open, setOpen] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);
    const formRef = useRef<HTMLFormElement>(null);

    function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setError("");
        setSuccess(false);
        const formData = new FormData(e.currentTarget);

        startTransition(async () => {
            try {
                const roleValue = formData.get("roleId");
                const roleId = roleValue === "" || roleValue === null ? null : Number(roleValue);
                const password = String(formData.get("password") ?? "");
                const roleChanged = roleValue !== null && roleId !== (user.role?.id ?? null);
                const result = await updateUserFromEditorAction({
                    userId: user.id,
                    name: String(formData.get("name") ?? ""),
                    phone: String(formData.get("phone_number") ?? ""),
                    ...(roleChanged ? { roleId } : {}),
                    ...(password ? { newPassword: password } : {}),
                });
                if (!result.success) {
                    setError("error" in result ? result.error : "Không thể cập nhật người dùng. Vui lòng thử lại.");
                    return;
                }

                setSuccess(true);
                setTimeout(() => { setOpen(false); setSuccess(false); }, 1200);
            } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Không thể cập nhật người dùng. Vui lòng thử lại.");
            }
        });
    }

    function handleDelete() {
        setShowDeleteConfirm(true);
    }

    function handleConfirmDelete() {
        setError("");
        startTransition(async () => {
            const res = await deleteUserCommand({ userId: user.id });
            if (res.success) {
                setShowDeleteConfirm(false);
                setOpen(false);
            } else {
                setError(res.error ?? "Lỗi xóa người dùng.");
                setShowDeleteConfirm(false);
            }
        });
    }

    function handleToggleActive() {
        setError("");
        startTransition(async () => {
            const res = await toggleActiveAction({ userId: user.id, isActive: !user.isActive });
            if (!res.success) {
                setError(res.error ?? "Lỗi cập nhật trạng thái.");
            }
        });
    }

    return (
        <>
            <button
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={() => { setOpen(true); setError(""); setSuccess(false); }}
                style={{ fontSize: "0.85rem", padding: "0.4rem 0.8rem" }}
            >
                Chỉnh sửa
            </button>

            {open && (
                <Portal>
                    <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
                    <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", }}>
                            <div style={{ display: "flex", flexDirection: "column" }}>
                                <h2 className={styles.modalTitle}>Chỉnh sửa người dùng</h2>
                                <p className={styles.modalSubtitle}>
                                    Cập nhật thông tin cho tài khoản: <strong>{user.name}</strong>
                                </p>
                            </div>

                            <button
                                type="button"
                                className={`${styles.btn} ${styles.btnSecondary}`}
                                onClick={() => setOpen(false)}
                            >
                                Đóng
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} ref={formRef}>
                            <input type="hidden" name="userId" value={user.id} />

                            <div className={styles.formGroup}>
                                <label className={styles.formLabel}>Họ tên *</label>
                                <input
                                    type="text"
                                    name="name"
                                    defaultValue={user.name}
                                    className={styles.formInput}
                                    required
                                    disabled={!canUpdate || pending}
                                />
                            </div>

                            <div className={styles.formGroup}>
                                <label className={styles.formLabel}>Số điện thoại *</label>
                                <input
                                    type="tel"
                                    name="phone_number"
                                    defaultValue={user.phone_number}
                                    className={styles.formInput}
                                    required
                                    disabled={!canUpdate || pending}
                                />
                            </div>

                            <div className={styles.formGroup}>
                                <label className={styles.formLabel}>Role</label>
                                <select
                                    name="roleId"
                                    defaultValue={user.role?.id?.toString() ?? ""}
                                    className={styles.formSelect}
                                    disabled={!canUpdate || pending}
                                >
                                    {user.role?.slug !== "admin" && (<>

                                        <option value="">— Chưa gán role —</option>

                                        {roles?.map((r) => (
                                            <option key={r.id} value={r.id}>
                                                {r.name}
                                            </option>
                                        ))}
                                    </>)}
                                </select>
                            </div>

                            <div className={styles.formGroup}>
                                <label className={styles.formLabel}>Mật khẩu mới (Tùy chọn)</label>
                                <input
                                    type="password"
                                    name="password"
                                    placeholder="Để trống nếu không đổi"
                                    className={styles.formInput}
                                    minLength={PASSWORD_MIN_LENGTH}
                                    disabled={!canResetPassword || pending}
                                />
                            </div>

                            {error && <p className={styles.errorMsg}>{error}</p>}
                            {success && <p className={styles.successMsg}>✓ Đã cập nhật thành công!</p>}

                            <div className={styles.modalActions} style={{ marginTop: "2rem", width: "100%", justifyContent: "center" }}>
                                {canUpdate && !isSelf && user.role?.slug !== "admin" && (
                                    <button
                                        type="button"
                                        className={`${styles.btn} ${user.isActive ? styles.btnSecondary : styles.btnPrimary}`}
                                        onClick={handleToggleActive}
                                        disabled={pending}
                                        title={user.isActive ? "Khoá tài khoản" : "Mở tài khoản"}
                                        style={{ flex: 1 }}
                                    >
                                        {pending ? "..." : (user.isActive ? "Khoá tài khoản" : "Mở tài khoản")}
                                    </button>
                                )}
                                {canDelete && (
                                    <button
                                        type="button"
                                        className={`${styles.btn} ${styles.btnDanger}`}
                                        onClick={handleDelete}
                                        disabled={pending}
                                        style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "0.25rem" }}
                                    >
                                        <TrashIcon width={16} height={12} />
                                        Xóa
                                    </button>
                                )}
                                {canUpdate && (
                                    <button
                                        type="submit"
                                        className={`${styles.btn} ${styles.btnPrimary}`}
                                        disabled={pending}
                                        style={{ flex: 1 }}
                                    >
                                        {pending ? "Đang lưu..." : "Lưu thay đổi"}
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>
            </Portal>
        )}

        {showDeleteConfirm && (
            <ConfirmDialog
                isOpen={showDeleteConfirm}
                title="Xác nhận xóa tài khoản"
                description={`Bạn có chắc chắn muốn xóa tài khoản "${user.name}" không? Hành động này không thể hoàn tác.`}
                variant="danger"
                confirmText={pending ? "Đang xóa..." : "Xóa người dùng"}
                cancelText="Hủy"
                isSubmitting={pending}
                onConfirm={handleConfirmDelete}
                onCancel={() => setShowDeleteConfirm(false)}
            />
        )}
        </>
    );
}

// Create User Modal    
export function CreateUserButton({ roles }: { roles: RoleOption[] }) {
    const [open, setOpen] = useState(false);
    const [pending, startTransition] = useTransition();
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);
    const formRef = useRef<HTMLFormElement>(null);

    function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setError("");
        setSuccess(false);
        const formData = new FormData(e.currentTarget);
        startTransition(async () => {
            const roleValue = formData.get("roleId");
            const res = await createUserCommand({
                name: String(formData.get("name") ?? ""),
                phone: String(formData.get("phone_number") ?? ""),
                password: String(formData.get("password") ?? ""),
                roleId: roleValue === "" || roleValue === null ? null : Number(roleValue),
            });
            if (res.success) {
                setSuccess(true);
                formRef.current?.reset();
                setTimeout(() => { setOpen(false); setSuccess(false); }, 1200);
            } else {
                setError(res.error ?? "Không thể tạo người dùng. Vui lòng thử lại.");
            }
        });
    }

    return (
        <>
            <button
                className={styles.createBtn}
                onClick={() => { setOpen(true); setError(""); setSuccess(false); }}
            >
                + Tạo người dùng
            </button>

            <Modal
                isOpen={open}
                onClose={() => setOpen(false)}
                title="Tạo người dùng mới"
                subtitle={
                    <>Tài khoản sẽ được tạo với trạng thái <strong>Chưa kích hoạt</strong>.</>
                }
            >
                <form ref={formRef} onSubmit={handleSubmit}>
                            <div className={styles.formGroup}>
                                <label className={styles.formLabel} htmlFor="create-name">
                                    Họ tên *
                                </label>
                                <input
                                    id="create-name"
                                    type="text"
                                    name="name"
                                    placeholder="Nguyễn Văn A"
                                    className={styles.formInput}
                                    required
                                    autoFocus
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label className={styles.formLabel} htmlFor="create-phone">
                                    Số điện thoại *
                                </label>
                                <input
                                    id="create-phone"
                                    type="tel"
                                    name="phone_number"
                                    placeholder="0912345678"
                                    className={styles.formInput}
                                    required
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label className={styles.formLabel} htmlFor="create-password">
                                    Mật khẩu *
                                </label>
                                <input
                                    id="create-password"
                                    type="password"
                                    name="password"
                                    placeholder={`Tối thiểu ${PASSWORD_MIN_LENGTH} ký tự`}
                                    className={styles.formInput}
                                    minLength={PASSWORD_MIN_LENGTH}
                                    required
                                />
                            </div>
                            <div className={styles.formGroup}>
                                <label className={styles.formLabel} htmlFor="create-role">
                                    Role (tùy chọn)
                                </label>
                                <select
                                    id="create-role"
                                    name="roleId"
                                    className={styles.formSelect}
                                    defaultValue=""
                                >
                                    <option value="">— Chưa gán role —</option>
                                    {roles.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            {error && <p className={styles.errorMsg}>{error}</p>}
                            {success && <p className={styles.successMsg}>✓ Đã tạo tài khoản thành công!</p>}
                            <div className={styles.modalActions}>
                                <button
                                    type="button"
                                    className={`${styles.btn} ${styles.btnSecondary}`}
                                    onClick={() => setOpen(false)}
                                >
                                    Hủy
                                </button>
                                <button
                                    type="submit"
                                    className={`${styles.btn} ${styles.btnPrimary}`}
                                    disabled={pending}
                                >
                                    {pending ? "Đang tạo..." : "Tạo tài khoản"}
                                </button>
                            </div>
                        </form>
            </Modal>
        </>
    );
}
