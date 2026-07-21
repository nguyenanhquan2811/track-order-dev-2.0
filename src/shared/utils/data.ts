import { OrderStatus } from "@prisma/client";
import { ArrowLeft, Clock, AlertTriangle, CheckCircle, Ban } from "lucide-react";

// format date time ( UTC +7 )
export function formatDateTime(date: Date): string {
    const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    const d = String(local.getUTCDate()).padStart(2, "0");
    const m = String(local.getUTCMonth() + 1).padStart(2, "0");
    const y = local.getUTCFullYear();
    const hr = String(local.getUTCHours()).padStart(2, "0");
    const min = String(local.getUTCMinutes()).padStart(2, "0");
    return `${hr}:${min} - ${d}/${m}/${y}`;
}


// display sla indicator (label , color, icon)
export function getSlaIndicator(deadline: Date, status: OrderStatus) {
    const isCompleted = ["DELIVERED", "SELF_PICKUP"].includes(status);
    if (isCompleted) {
        return {
            text: "Đã hoàn thành",
            color: "var(--color-success)", // Xanh lá
            icon: CheckCircle,
        };
    }

    if (status === "CANCELLED") {
        return {
            text: "Đã hủy",
            color: "#6b7280", // Xám
            icon: ArrowLeft,
        };
    }

    const now = new Date();
    const diff = deadline.getTime() - now.getTime();

    if (diff < 0) {
        return {
            text: "Đã trễ hạn",
            color: "var(--color-danger)", // Đỏ
            icon: Ban,
        };
    }

    // Nếu còn dưới 1 giờ
    if (diff < 1 * 60 * 60 * 1000) {
        return {
            text: "Sắp trễ hạn (Còn dưới 1 giờ)",
            color: "#ea580c", // Cam
            icon: AlertTriangle,
        };
    }

    return {
        text: "Đang trong khung giờ cho phép",
        color: "#2563eb", // Xanh dương
        icon: Clock,
    };
}
