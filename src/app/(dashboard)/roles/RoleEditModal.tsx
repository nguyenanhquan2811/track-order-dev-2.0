"use client";

import { useState, useTransition } from "react";
import styles from "./page.module.css";
import { updateRolePermissionsAction, unassignAllUsersFromRoleAction, deleteRoleAction } from "@/modules/roles/actions";
import type { PermissionsByGroup, PermissionItem, RoleWithDetails } from "@/modules/roles/types";
import { Portal } from "@/shared/components/Portal";
import { useLoadingScope } from "@/shared/context/LoadingContext";

// ─── Edit Permissions Modal ───────────────────────────────────────────────────

export function EditRoleButton({
    role,
    groupedPermissions,
}: {
    role: RoleWithDetails;
    groupedPermissions: PermissionsByGroup;
}) {
    const [open, setOpen] = useState(false);
    const [pending, startTransition] = useTransition();
    useLoadingScope(pending, "Đang cập nhật vai trò…");
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);

    // Khởi tạo state selected permissions từ role hiện tại
    const initialPerms = new Set(role.rolePermissions.map(rp => rp.permission.id));
    const [selectedPerms, setSelectedPerms] = useState<Set<number>>(initialPerms);

    function handleTogglePerm(permId: number) {
        const next = new Set(selectedPerms);
        if (next.has(permId)) next.delete(permId);
        else next.add(permId);
        setSelectedPerms(next);
    }

    function handleSelectGroup(perms: PermissionItem[], selectAll: boolean) {
        const next = new Set(selectedPerms);
        perms.forEach(p => {
            if (selectAll) next.add(p.id);
            else next.delete(p.id);
        });
        setSelectedPerms(next);
    }

    function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setError("");
        setSuccess(false);

        const formData = new FormData(e.currentTarget);
        const name = formData.get("name")?.toString() || role.name;
        const description = formData.get("description")?.toString() || role.description || "";
        const permissionIds = Array.from(selectedPerms);

        startTransition(async () => {
            const res = await updateRolePermissionsAction({ roleId: role.id, name, description, permissionIds });
            if (res.success) {
                setSuccess(true);
                setTimeout(() => { setOpen(false); setSuccess(false); }, 1200);
            } else {
                setError(res.error ?? "Không thể cập nhật vai trò. Vui lòng thử lại.");
            }
        });
    }

    return (
        <>
            <button className={styles.btnEdit} onClick={() => {
                setOpen(true);
                setSelectedPerms(new Set(role.rolePermissions.map(rp => rp.permission.id)));
                setError("");
                setSuccess(false);
            }}>
                ✎ Chỉnh sửa
            </button>

            {open && (
                <Portal>
                    <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
                        <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
                            <h2 className={styles.modalTitle}>Chỉnh sửa Vai trò</h2>
                            <p className={styles.modalSubtitle}>Đang chỉnh sửa: <strong>{role.name}</strong></p>

                            <form onSubmit={handleSubmit}>
                                <div className={styles.formGroup}>
                                    <label className={styles.formLabel} htmlFor="edit-name">Tên vai trò *</label>
                                    <input
                                        id="edit-name"
                                        name="name"
                                        type="text"
                                        className={styles.formInput}
                                        defaultValue={role.name}
                                        required
                                    />
                                </div>

                                <div className={styles.formGroup}>
                                    <label className={styles.formLabel} htmlFor="edit-desc">Mô tả</label>
                                    <textarea
                                        id="edit-desc"
                                        name="description"
                                        className={styles.formTextarea}
                                        defaultValue={role.description || ""}
                                    />
                                </div>

                                <div className={styles.formGroup} style={{ marginTop: "1rem" }}>
                                    <label className={styles.formLabel}>Quyền hạn (Permissions) ({selectedPerms.size})</label>

                                    <div className={styles.permCheckSection}>
                                        {Object.entries(groupedPermissions).map(([group, perms]) => {
                                            const isAllSelected = perms.every(p => selectedPerms.has(p.id));

                                            return (
                                                <div key={group} className={styles.permCheckGroup}>
                                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                        <div className={styles.permCheckGroupLabel}>{group}</div>
                                                        <div className={styles.permCheckActions}>
                                                            <button
                                                                type="button"
                                                                className={styles.btnSmall}
                                                                onClick={() => handleSelectGroup(perms, !isAllSelected)}
                                                            >
                                                                {isAllSelected ? "Bỏ chọn nhóm" : "Chọn nhóm"}
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {perms.map(p => (
                                                        <label key={p.id} className={styles.permCheckItem}>
                                                            <input
                                                                type="checkbox"
                                                                checked={selectedPerms.has(p.id)}
                                                                onChange={() => handleTogglePerm(p.id)}
                                                            />
                                                            <span className={styles.permCheckItemLabel}>
                                                                {p.description || p.code}
                                                            </span>
                                                        </label>
                                                    ))}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {error && <p className={styles.errorMsg}>{error}</p>}
                                {success && <p className={styles.successMsg}>✓ Cập nhật vai trò thành công!</p>}

                                <div className={styles.modalActions}>
                                    <button type="button" className={styles.btnSecondary} onClick={() => setOpen(false)}>Hủy</button>
                                    <button type="submit" className={styles.btnPrimary} disabled={pending}>
                                        {pending ? "Đang lưu..." : "Cập nhật"}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </Portal>
            )}
        </>
    );
}


// ─── Delete & Unassign Role Button ────────────────────────────────────────────

export function DeleteRoleButton({ role }: { role: RoleWithDetails }) {
    const [open, setOpen] = useState(false);
    const [pending, startTransition] = useTransition();
    useLoadingScope(pending, "Đang cập nhật vai trò…");
    const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [hasUsersError, setHasUsersError] = useState(false);

    function handleDelete() {
        setFeedback(null);
        setHasUsersError(false);
        startTransition(async () => {
            const res = await deleteRoleAction({ roleId: role.id });
            if (res.success) {
                setOpen(false);
            } else {
                setFeedback({ type: "error", text: res.error ?? "Không thể xóa vai trò." });
                if ("hasUsers" in res && res.hasUsers) {
                    setHasUsersError(true);
                }
            }
        });
    }

    function handleUnassignAll() {
        setFeedback(null);
        startTransition(async () => {
            const res = await unassignAllUsersFromRoleAction({ roleId: role.id });
            if (res.success && "unassignedCount" in res) {
                setHasUsersError(false);
                setFeedback({ type: "success", text: `Đã gỡ vai trò khỏi ${res.unassignedCount} người dùng.` });
            } else {
                setFeedback({ type: "error", text: res.error ?? "Không thể gỡ vai trò." });
            }
        });
    }

    return (
        <>
            <button className={styles.btnDelete} onClick={() => { setOpen(true); setFeedback(null); setHasUsersError(false); }}>
                🗑 Xóa
            </button>

            {open && (
                <Portal>
                    <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
                        <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
                            <h2 className={styles.modalTitle}>Xác nhận Xóa Vai trò</h2>
                            <p className={styles.modalSubtitle}>
                                Vai trò: <strong>{role.name}</strong> ({role.slug})
                            </p>

                            <div className={styles.warnBox}>
                                ⚠️ Vai trò sẽ bị xóa vĩnh viễn. Hãy kiểm tra kỹ trước khi tiếp tục.
                            </div>

                            {feedback && (
                                <div
                                    className={feedback.type === "error" ? styles.errorMsg : styles.successMsg}
                                    role={feedback.type === "error" ? "alert" : "status"}
                                    style={{ marginBottom: "1rem" }}
                                >
                                    {feedback.text}
                                </div>
                            )}

                            {hasUsersError && (
                                <div style={{ marginBottom: "1rem" }}>
                                    <p style={{ fontSize: "0.85rem", color: "var(--color-text)" }}>
                                        Bạn có muốn hệ thống tự động gỡ vai trò này khỏi tất cả người dùng không?
                                    </p>
                                    <button
                                        type="button"
                                        className={styles.btnUnassign}
                                        onClick={handleUnassignAll}
                                        disabled={pending}
                                        style={{ marginTop: "0.5rem" }}
                                    >
                                        {pending ? "Đang gỡ..." : "Gỡ vai trò khỏi tất cả người dùng"}
                                    </button>
                                </div>
                            )}

                            <div className={styles.modalActions}>
                                <button type="button" className={styles.btnSecondary} onClick={() => setOpen(false)}>Hủy</button>
                                <button
                                    type="button"
                                    className={styles.btnDangerModal}
                                    onClick={handleDelete}
                                    disabled={pending || hasUsersError}
                                >
                                    {pending ? "Đang xử lý..." : "Xóa Vai trò"}
                                </button>
                            </div>
                        </div>
                    </div>
                </Portal>
            )}
        </>
    );
}
