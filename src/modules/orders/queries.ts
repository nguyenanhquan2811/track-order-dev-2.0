import { prisma } from "@/infrastructure/db";
import { hasPermission } from "@/permissions/guards";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { OrderFilterParams, Shipper } from "./types";
import { OrderStatus, PaymentStatus } from "@prisma/client";


/**
 * Lấy danh sách đơn hàng có áp dụng phân quyền và bộ lọc (Filters)
 * 
 * Quy tắc phân quyền dữ liệu (Data Visibility):
 * - sales: Chỉ nhìn thấy đơn hàng do chính mình tạo (createdById = userId)
 * - delivery: Chỉ nhìn thấy đơn hàng được gán cho mình giao (deliveryPersonId = userId)
 * - coordinator, accountant, admin: Nhìn thấy toàn bộ đơn hàng trong hệ thống
 * 
 * @param params Tham số lọc gửi từ client (search, ownByMe, status, paymentStatus, orderType, startDate, endDate)
 * @param userSession Session của người dùng hiện tại
 */
export async function getOrders(params: OrderFilterParams, userSession: any) {
    // check auth
    if (!userSession || !userSession.user) {
        throw new Error("UNAUTHORIZED");
    }
    // check permission
    requirePermission(userSession, PERMISSIONS.ORDER.VIEW);
    const { id: userId } = userSession.user;

    // ============================================= Lọc đơn hàng theo filter =============================================
    // Khởi tạo điều kiện where của Prisma
    const whereClause: any = {};

    // Lọc theo từ khóa tìm kiếm (mã đơn hàng hoặc tên khách hàng)
    if (params.search && params.search.trim() !== "") {
        const searchTrimmed = params.search.trim();
        whereClause.OR = [
            { orderCode: { contains: searchTrimmed, mode: "insensitive" } },
            { customerName: { contains: searchTrimmed, mode: "insensitive" } },
        ];
    }

    // lọc theo trạng thái đơn hàng, nhóm đơn hàng hoàn thành và đơn hàng chờ xử lý
    if (params.status) {
        whereClause.orderStatus = params.status;
    } else if (params.taskStatus === "completed") {
        whereClause.orderStatus = { in: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] };
    } else if (params.taskStatus === "action_needed") {
        if (hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)) {
            whereClause.orderStatus = { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] };
        } else {
            whereClause.orderStatus = { notIn: [OrderStatus.DELIVERING, OrderStatus.DELIVERED, OrderStatus.CANCELLED] };
        }
    }

    // lọc theo trạng thái thanh toán
    if (params.paymentStatus) {
        whereClause.paymentStatus = params.paymentStatus;
    } else if (params.taskStatus === "unpaid") {
        whereClause.paymentStatus = { notIn: [PaymentStatus.PAID, PaymentStatus.CASH] };
    } else if (params.taskStatus === "paid") {
        whereClause.paymentStatus = { in: [PaymentStatus.PAID, PaymentStatus.CASH] };
    }

    // lọc theo loại đơn hàng
    if (params.orderType) {
        whereClause.orderType = params.orderType;
    }

    // lọc theo hình thức giao hàng
    if (params.orderDelivery) {
        whereClause.orderDelivery = params.orderDelivery;
    }

    // Lọc theo khoảng ngày tạo đơn
    if (params.startDate || params.endDate) {
        whereClause.createdAt = {};
        if (params.startDate) {
            whereClause.createdAt.gte = new Date(params.startDate + "T00:00:00.000Z");
        }
        if (params.endDate) {
            whereClause.createdAt.lte = new Date(params.endDate + "T23:59:59.999Z");
        }
    }

    // Truy vấn database
    const PAGE_LIMIT = params.limit ?? 100;
    const PAGE_SKIP = params.skip ?? 0;

    const orders = await prisma.order.findMany({
        where: whereClause,
        orderBy: {
            createdAt: "desc",
        },
        // Lấy thêm 1 bản ghi để biết còn trang tiếp theo không
        take: Number(PAGE_LIMIT) + 1,
        skip: Number(PAGE_SKIP),
        include: {
            createdBy: {
                select: {
                    id: true,
                    name: true,
                    phone_number: true,
                },
            },
            deliveryPerson: {
                select: {
                    id: true,
                    name: true,
                    phone_number: true,
                },
            },
        },
    });

    // Xác định còn trang tiếp theo không
    const hasMore = orders.length > PAGE_LIMIT;
    const data = hasMore ? orders.slice(0, PAGE_LIMIT) : orders;


    // ============================================= lọc theo đơn hàng do mình tạo / giao =============================================
    if (params.ownByMe === "own") {
        const filtered = data.filter((order) => order.createdBy.id === userId || order.deliveryPerson?.id === userId);
        return { orders: filtered, hasMore };
    } else if (params.ownByMe === "notassigned") {
        const filtered = data.filter((order) => order.deliveryPerson?.id === undefined);
        return { orders: filtered, hasMore };
    }

    // lọc theo SLA
    if (params.sla === "late") {
        const filtered = data.filter((order) => order.slaDeadline < new Date() && order.orderStatus !== "DELIVERED" && order.orderStatus !== "CANCELLED");
        return { orders: filtered, hasMore };
    } else if (params.sla === "on_time") {
        const filtered = data.filter((order) => order.slaDeadline >= new Date() && order.orderStatus === "DELIVERED");
        return { orders: filtered, hasMore };
    }

    return { orders: data, hasMore };
}


/**
 * Lấy chi tiết đơn hàng theo ID có áp dụng kiểm tra quyền sở hữu đơn hàng
 * 
 * @param orderId ID của đơn hàng cần lấy chi tiết
 * @param userSession Session của người dùng hiện tại
 */
export async function getOrderById(orderId: number, userSession: any) {
    // check auth
    if (!userSession || !userSession.user) {

        throw new Error("UNAUTHORIZED");
    }
    const { id: userId } = userSession.user;

    // check permission view:detail 
    if (!hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.VIEW_DETAIL)) {
        throw new Error("FORBIDDEN");
    }



    const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
            createdBy: {
                select: {
                    id: true,
                    name: true,
                    phone_number: true,
                },
            },
            deliveryPerson: {
                select: {
                    id: true,
                    name: true,
                    phone_number: true,
                },
            },
            statusLogs: {
                orderBy: {
                    createdAt: "desc",
                },
                include: {
                    changedBy: {
                        select: {
                            id: true,
                            name: true,
                            phone_number: true,
                            role: {
                                select: {
                                    name: true,
                                },
                            },
                        },
                    },
                    oldDeliveryPerson: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                    newDeliveryPerson: {
                        select: {
                            id: true,
                            name: true,
                        },
                    },
                },
            },
            photos: {
                orderBy: {
                    createdAt: "asc",
                },
            },
        },
    });

    if (!order) {
        throw new Error("Not Found");
    }

    // check permission update:delivery and order is assigned to this user if user has update_delivery
    if (hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)
        && !hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR)
    ) {
        // chặn truy cập đối với tài xế nếu họ k được gán cho đơn.
        if (order.deliveryPersonId !== userId) {
            throw new Error("FORBIDDEN");
        }
    }

    return order;
}




/**
 * Lấy danh sách shipper (users có permission order:update:delivery)
 * Dùng khi assign delivery person cho đơn hàng
 */
export async function getShippers(): Promise<Shipper[]> {
    return await prisma.user.findMany({
        where: {
            isActive: true,
            role: {
                rolePermissions: {
                    some: {
                        permission: {
                            code: PERMISSIONS.ORDER.UPDATE_DELIVERY,
                        },
                    },
                },
            },
        },
        select: {
            id: true,
            name: true,
            phone_number: true,
        },
        orderBy: { name: "asc" },
    });
}
