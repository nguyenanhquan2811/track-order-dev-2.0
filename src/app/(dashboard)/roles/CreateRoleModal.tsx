"use client";

import { useRef, useState, useTransition } from "react";
import styles from "./page.module.css";
import { createRoleAction } from "@/modules/roles/actions";
import type { PermissionsByGroup, PermissionItem } from "@/modules/roles/types";
import { Portal } from "@/shared/components/Portal";
import { useLoadingScope } from "@/shared/context/LoadingContext";

export function CreateRoleButton({
    groupedPermissions,
}: {
    groupedPermissions: PermissionsByGroup;
}) {
    const [open, setOpen] = useState(false);
    const [pending, startTransition] = useTransition();
    useLoadingScope(pending, "Đang tạo vai trò…");
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);
    
    // Quản lý state của các checkboxes (lưu các permission ID được chọn)
    const [selectedPerms, setSelectedPerms] = useState<Set<number>>(new Set());

    const formRef = useRef<HTMLFormElement>(null);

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
        const name = formData.get("name")?.toString() || "";
        const slug = formData.get("slug")?.toString() || "";
        const description = formData.get("description")?.toString() || "";
        const permissionIds = Array.from(selectedPerms);

        startTransition(async () => {
            const res = await createRoleAction({ name, slug, description, permissionIds });
            if (res.success) {
                setSuccess(true);
                formRef.current?.reset();
                setSelectedPerms(new Set());
                setTimeout(() => { setOpen(false); setSuccess(false); }, 1200);
            } else {
                setError(res.error ?? "Không thể tạo vai trò. Vui lòng thử lại.");
            }
        });
    }

    // Auto-generate slug from name (cơ bản)
    function handleNameChange(e: React.ChangeEvent<HTMLInputElement>) {
        const name = e.target.value;
        const slugInput = formRef.current?.elements.namedItem("slug") as HTMLInputElement;
        if (slugInput && !slugInput.value) { // chỉ tự sinh nếu chưa có giá trị
            const generated = name
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "")
                .replace(/đ/g, "d")
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "");
            slugInput.value = generated;
        }
    }

    return (
        <>
            <button className={styles.createBtn} onClick={() => setOpen(true)}>
                + Tạo vai trò mới
            </button>

            {open && (
                <Portal>
                    <div className={styles.modalOverlay} onClick={() => setOpen(false)}>
                        <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
                            <h2 className={styles.modalTitle}>Tạo Vai trò (Role) mới</h2>
                            <p className={styles.modalSubtitle}>Định nghĩa một vai trò và phân quyền hệ thống tương ứng.</p>

                            <form ref={formRef} onSubmit={handleSubmit}>
                                <div className={styles.formGroup}>
                                    <label className={styles.formLabel} htmlFor="role-name">Tên vai trò *</label>
                                    <input
                                        id="role-name"
                                        name="name"
                                        type="text"
                                        className={styles.formInput}
                                        required
                                        onChange={handleNameChange}
                                        placeholder="VD: Quản lý chi nhánh"
                                        autoFocus
                                    />
                                </div>

                                <div className={styles.formGroup}>
                                    <label className={styles.formLabel} htmlFor="role-slug">Mã (Slug) *</label>
                                    <input
                                        id="role-slug"
                                        name="slug"
                                        type="text"
                                        className={styles.formInput}
                                        required
                                        pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
                                        title="Chữ thường, số và dấu gạch ngang"
                                        placeholder="VD: quan-ly-chi-nhanh"
                                    />
                                    <span className={styles.formHint}>Chỉ dùng chữ thường không dấu, số, dấu gạch ngang (-).</span>
                                </div>

                                <div className={styles.formGroup}>
                                    <label className={styles.formLabel} htmlFor="role-desc">Mô tả</label>
                                    <textarea
                                        id="role-desc"
                                        name="description"
                                        className={styles.formTextarea}
                                        placeholder="Quyền hạn của vai trò này..."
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
                                {success && <p className={styles.successMsg}>✓ Tạo vai trò thành công!</p>}

                                <div className={styles.modalActions}>
                                    <button type="button" className={styles.btnSecondary} onClick={() => setOpen(false)}>Hủy</button>
                                    <button type="submit" className={styles.btnPrimary} disabled={pending}>
                                        {pending ? "Đang tạo..." : "Tạo vai trò"}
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
