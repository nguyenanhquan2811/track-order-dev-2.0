"use client";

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

/**
 * Single-select giữ lại cho các màn hình cần chọn đúng một permission.
 * Trang quản trị notification mới dùng PermissionMultiSelect để áp dụng logic OR.
 */
export function PermissionSelect({ permissions, value, onChange, disabled = false }: PermissionSelectProps) {
    return (
        <select
            className={styles.select}
            value={value}
            disabled={disabled}
            onChange={(event) => onChange(Number(event.target.value))}
        >
            {permissions.map((permission) => (
                <option key={permission.id} value={permission.id}>
                    {permission.description ?? permission.code} ({permission.code})
                </option>
            ))}
        </select>
    );
}
