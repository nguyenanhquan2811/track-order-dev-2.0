"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./PermissionMultiSelect.module.css";

export interface PermissionOption {
    id: number;
    code: string;
    description: string | null;
    group: string;
}

interface PermissionMultiSelectProps {
    permissions: PermissionOption[];
    selectedPermissionIds: number[];
    onChange: (permissionIds: number[]) => void;
}

const GROUP_NAMES: Record<string, string> = {
    order: "Đơn hàng",
    delivery: "Giao hàng",
    payment: "Thanh toán",
    user: "Người dùng",
    role: "Vai trò & Phân quyền",
    audit: "Lịch sử & Audit",
    system_setting: "Cấu hình hệ thống",
};

/**
 * Multi-select permission gọn gàng với popover tự đóng khi click bên ngoài (click-outside).
 * Các permission được chọn áp dụng theo logic OR cho thông báo.
 */
export function PermissionMultiSelect({ permissions, selectedPermissionIds, onChange }: PermissionMultiSelectProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);

    // 1. Tự động đóng dropdown khi người dùng bấm ra ngoài hoặc nhấn phím Escape
    useEffect(() => {
        if (!isOpen) return;

        function handleClickOutside(event: MouseEvent | TouchEvent) {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setIsOpen(false);
            }
        }

        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("touchstart", handleClickOutside);
        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("touchstart", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen]);

    // Focus input tìm kiếm khi mở popover
    useEffect(() => {
        if (isOpen && searchInputRef.current) {
            searchInputRef.current.focus();
        }
    }, [isOpen]);

    /** Thêm hoặc gỡ một permission, luôn giữ ít nhất một lựa chọn hợp lệ. */
    function togglePermission(permissionId: number) {
        const isSelected = selectedPermissionIds.includes(permissionId);

        // Không cho tạo rule rỗng vì rule rỗng không có ý nghĩa permission.
        if (isSelected && selectedPermissionIds.length === 1) return;

        onChange(
            isSelected
                ? selectedPermissionIds.filter((id) => id !== permissionId)
                : [...selectedPermissionIds, permissionId],
        );
    }

    // Danh sách quyền đã chọn
    const selectedPermissions = useMemo(
        () => permissions.filter((p) => selectedPermissionIds.includes(p.id)),
        [permissions, selectedPermissionIds],
    );

    // Lọc theo từ khóa tìm kiếm
    const filteredPermissions = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        if (!query) return permissions;

        return permissions.filter((p) => {
            const desc = (p.description ?? "").toLowerCase();
            const code = p.code.toLowerCase();
            return desc.includes(query) || code.includes(query);
        });
    }, [permissions, searchQuery]);

    // Nhóm các quyền theo group
    const groupedPermissions = useMemo(() => {
        const groups = new Map<string, PermissionOption[]>();
        for (const permission of filteredPermissions) {
            const groupKey = permission.group || "Khác";
            const currentList = groups.get(groupKey) ?? [];
            currentList.push(permission);
            groups.set(groupKey, currentList);
        }
        return Array.from(groups.entries());
    }, [filteredPermissions]);

    // Chuỗi hiển thị ở nút Trigger
    const triggerLabel = useMemo(() => {
        // if (selectedPermissions.length === 0) return "Chưa chọn quyền"; // logic hiện tại k có trường hợp này xảy ra vì đã có lock it và sẽ luôn có ít nhất 1 quyền được chọn
        if (selectedPermissions.length === 1) {
            return selectedPermissions[0].description ?? selectedPermissions[0].code;
        }
        return `Đã chọn ${selectedPermissions.length} quyền`;
    }, [selectedPermissions]);

    return (
        <div ref={containerRef} className={styles.container}>
            <button
                type="button"
                className={`${styles.trigger} ${isOpen ? styles.triggerActive : ""}`}
                onClick={() => setIsOpen((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                title={selectedPermissions.map((p) => p.description ?? p.code).join(", ")}
            >
                <span className={styles.triggerMain}>
                    <span className={styles.triggerIcon}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                    </span>

                    <span className={styles.triggerText}>{triggerLabel}</span>
                </span>

                <span className={styles.triggerMeta}>
                    <svg
                        className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ""}`}
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="m6 9 6 6 6-6" />
                    </svg>
                </span>
            </button>

            {/* Menu thả xuống hiển thị danh sách quyền */}
            {isOpen && (
                <div className={styles.dropdownMenu} role="dialog" aria-label="Phân quyền nhận thông báo">
                    <div className={styles.menuHeader}>
                        <div className={styles.menuHeaderTop}>
                            <h3 className={styles.menuTitle}>Quyền nhận thông báo</h3>
                        </div>
                        <p className={styles.menuHint}>
                            User có ít nhất một quyền được chọn sẽ nhận thông báo khi sự kiện phát sinh.
                        </p>
                    </div>

                    {permissions.length > 6 && (
                        <div className={styles.searchBox}>
                            <span className={styles.searchIcon}>
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="11" cy="11" r="8" />
                                    <path d="m21 21-4.3-4.3" />
                                </svg>
                            </span>
                            <input
                                ref={searchInputRef}
                                type="text"
                                className={styles.searchInput}
                                placeholder="Tìm kiếm theo tên hoặc mã quyền..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    className={styles.clearSearch}
                                    onClick={() => setSearchQuery("")}
                                    aria-label="Xóa tìm kiếm"
                                >
                                    ✕
                                </button>
                            )}
                        </div>
                    )}

                    <div className={styles.optionsList}>
                        {groupedPermissions.length === 0 ? (
                            <div className={styles.noResults}>Không tìm thấy quyền phù hợp.</div>
                        ) : (
                            groupedPermissions.map(([groupKey, groupItems]) => (
                                <div key={groupKey}>
                                    {groupedPermissions.length > 1 && (
                                        <div className={styles.groupLabel}>
                                            {GROUP_NAMES[groupKey] ?? groupKey}
                                        </div>
                                    )}
                                    {groupItems.map((permission) => {
                                        const isSelected = selectedPermissionIds.includes(permission.id);
                                        const isLocked = isSelected && selectedPermissionIds.length === 1;

                                        return (
                                            <label
                                                key={permission.id}
                                                className={`${styles.optionItem} ${isSelected ? styles.optionItemSelected : ""} ${isLocked ? styles.optionItemLocked : ""}`}
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    togglePermission(permission.id);
                                                }}
                                            >
                                                <span className={styles.checkboxWrapper}>
                                                    <input
                                                        type="checkbox"
                                                        className={styles.checkboxInput}
                                                        checked={isSelected}
                                                        disabled={isLocked}
                                                        onChange={() => { }}
                                                    />
                                                </span>
                                                <div className={styles.optionContent}>
                                                    <span className={styles.optionLabel}>
                                                        {permission.description ?? permission.code}
                                                    </span>
                                                    <code className={styles.optionCode}>{permission.code}</code>
                                                    {isLocked && (
                                                        <span className={styles.lockedBadge}>
                                                            🔒 Bắt buộc giữ ít nhất 1 quyền
                                                        </span>
                                                    )}
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            ))
                        )}
                    </div>

                    <div className={styles.menuFooter}>
                        <span className={styles.footerSummary}>
                            Đã chọn: <strong>{selectedPermissions.length}</strong> / {permissions.length} quyền
                        </span>
                        <button
                            type="button"
                            className={styles.closeButton}
                            onClick={() => setIsOpen(false)}
                        >
                            Đóng
                        </button>
                    </div>
                </div>
            )}

            {/* Footer hiển thị danh sách quyền được chọn */}
            {selectedPermissions.length > 1 && (
                <div className={styles.footer}>
                    <span className={styles.selectedPermission}>
                        {selectedPermissions.map((p) => p.description ?? p.code).join(", ")}
                    </span>
                </div>
            )}
        </div>
    );
}
