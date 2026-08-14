"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./PermissionSelect.module.css";

export interface PermissionOption {
    id: number;
    code: string;
    description: string | null;
    group: string;
}

interface PermissionSelectProps {
    permissions: PermissionOption[];
    value: number;
    onChange: (permissionId: number) => void;
    disabled?: boolean;
}

const GROUP_LABELS: Record<string, string> = {
    order: "📦 Đơn hàng (Order)",
    ORDER: "📦 Đơn hàng (Order)",
    delivery: "🚚 Giao hàng (Delivery)",
    DELIVERY: "🚚 Giao hàng (Delivery)",
    payment: "💳 Thanh toán (Payment)",
    PAYMENT: "💳 Thanh toán (Payment)",
    user: "👤 Người dùng (User)",
    USER: "👤 Người dùng (User)",
    role: "🛡️ Vai trò (Role)",
    ROLE: "🛡️ Vai trò (Role)",
    audit: "📜 Nhật ký (Audit)",
    AUDIT: "📜 Nhật ký (Audit)",
    system_setting: "⚙️ Cài đặt hệ thống",
    SYSTEM_SETTING: "⚙️ Cài đặt hệ thống",
};

/**
 * Custom Dropdown selector cho danh sách permissions với phân nhóm, tìm kiếm và badge code.
 */
export function PermissionSelect({
    permissions,
    value,
    onChange,
    disabled = false,
}: PermissionSelectProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const containerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const listId = useId();

    const selectedPermission = useMemo(
        () => permissions.find((p) => p.id === value),
        [permissions, value],
    );

    // Đóng dropdown khi click ra ngoài hoặc bấm Escape
    useEffect(() => {
        if (!isOpen) return;

        function handleClickOutside(event: MouseEvent) {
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
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen]);

    // Tự động focus ô tìm kiếm khi mở popup
    useEffect(() => {
        if (isOpen && searchInputRef.current) {
            searchInputRef.current.focus();
        }
    }, [isOpen]);

    // Lọc permission theo từ khóa tìm kiếm
    const filteredPermissions = useMemo(() => {
        const query = searchTerm.trim().toLowerCase();
        if (!query) return permissions;
        return permissions.filter((p) => {
            const descMatch = (p.description ?? "").toLowerCase().includes(query);
            const codeMatch = p.code.toLowerCase().includes(query);
            const groupMatch = p.group.toLowerCase().includes(query);
            return descMatch || codeMatch || groupMatch;
        });
    }, [permissions, searchTerm]);

    // Phân nhóm permissions
    const groupedPermissions = useMemo(() => {
        const groups: Record<string, PermissionOption[]> = {};
        for (const item of filteredPermissions) {
            const groupKey = item.group || "OTHER";
            if (!groups[groupKey]) {
                groups[groupKey] = [];
            }
            groups[groupKey].push(item);
        }
        return groups;
    }, [filteredPermissions]);

    function handleSelect(permissionId: number) {
        onChange(permissionId);
        setIsOpen(false);
        setSearchTerm("");
    }

    return (
        <div ref={containerRef} className={styles.container}>
            {/* Trigger Button */}
            <button
                type="button"
                className={`${styles.trigger} ${isOpen ? styles.triggerOpen : ""}`}
                onClick={() => !disabled && setIsOpen((prev) => !prev)}
                disabled={disabled}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
            >
                <div className={styles.triggerContent}>
                    <span className={styles.triggerLabel}>
                        {selectedPermission?.description ?? selectedPermission?.code ?? "Chọn quyền..."}
                    </span>
                    {selectedPermission?.code && (
                        <code className={styles.triggerBadge}>{selectedPermission.code}</code>
                    )}
                </div>

                <svg
                    className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ""}`}
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    width="18"
                    height="18"
                >
                    <path
                        fillRule="evenodd"
                        d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                        clipRule="evenodd"
                    />
                </svg>
            </button>

            {/* Dropdown Menu */}
            {isOpen && (
                <div className={styles.dropdown} role="listbox" id={listId}>
                    {/* Quick Search */}
                    <div className={styles.searchWrapper}>
                        <svg
                            className={styles.searchIcon}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            width="15"
                            height="15"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
                            />
                        </svg>
                        <input
                            ref={searchInputRef}
                            type="text"
                            className={styles.searchInput}
                            placeholder="Tìm theo tên hoặc mã code..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                className={styles.clearSearch}
                                onClick={() => setSearchTerm("")}
                                title="Xóa tìm kiếm"
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    {/* Options List */}
                    <div className={styles.optionsList}>
                        {Object.keys(groupedPermissions).length === 0 ? (
                            <div className={styles.emptyState}>
                                Không tìm thấy quyền phù hợp
                            </div>
                        ) : (
                            Object.entries(groupedPermissions).map(([groupKey, items]) => (
                                <div key={groupKey} className={styles.groupSection}>
                                    <div className={styles.groupHeader}>
                                        {GROUP_LABELS[groupKey] ?? groupKey.toUpperCase()}
                                    </div>
                                    {items.map((perm) => {
                                        const isSelected = perm.id === value;
                                        return (
                                            <button
                                                key={perm.id}
                                                type="button"
                                                role="option"
                                                aria-selected={isSelected}
                                                className={`${styles.optionItem} ${isSelected ? styles.optionSelected : ""}`}
                                                onClick={() => handleSelect(perm.id)}
                                            >
                                                <div className={styles.optionDetails}>
                                                    <span className={styles.optionDescription}>
                                                        {perm.description ?? perm.code}
                                                    </span>
                                                    <code className={styles.optionCode}>{perm.code}</code>
                                                </div>

                                                {isSelected && (
                                                    <svg
                                                        className={styles.checkIcon}
                                                        viewBox="0 0 20 20"
                                                        fill="currentColor"
                                                        width="16"
                                                        height="16"
                                                    >
                                                        <path
                                                            fillRule="evenodd"
                                                            d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                                                            clipRule="evenodd"
                                                        />
                                                    </svg>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
