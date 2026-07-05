import { auth } from "@/infrastructure/auth";
import { hasPermission } from "@/permissions/guards";
import { PERMISSIONS } from "@/permissions/registry";
import { DeleteOrderClient } from "./DeleteOrderClient";

export async function DeleteOrder({ orderId }: { orderId: number }) {
    const session = await auth();
    
    // Kiểm tra quyền xóa đơn hàng
    const canDelete = hasPermission(session?.user?.permissions, PERMISSIONS.ORDER.DELETE);

    if (!canDelete) {
        return null; // Ẩn nút xóa nếu không có quyền
    }

    return <DeleteOrderClient orderId={orderId} />;
}
