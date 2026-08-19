import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { DeleteOrderClient } from "./DeleteOrderClient";

export function DeleteOrder({ orderId, version, permissions }: { orderId: number; version: number; permissions: string[] }) {
    // Kiểm tra quyền xóa đơn hàng
    const canDelete = hasPermission(permissions, PERMISSIONS.ORDER.DELETE);

    if (!canDelete) {
        return null; // Ẩn nút xóa nếu không có quyền
    }

    return <DeleteOrderClient orderId={orderId} version={version} />;
}
