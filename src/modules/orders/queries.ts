import { prisma } from "@/infrastructure/db";
import { hasPermission } from "@/permissions/guards";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { OrderFilterParams, Shipper } from "./types";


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



    // lọc theo trạng thái đơn hàng
    if (params.status) {
        whereClause.orderStatus = params.status;
    } else if (params.taskStatus === "completed") {
        whereClause.orderStatus = { in: ["DELIVERED", "CANCELLED"] };
    } else if (params.taskStatus === "action_needed") {
        if (hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)) {
            whereClause.orderStatus = { notIn: ["DELIVERED", "CANCELLED"] };
        } else {
            whereClause.orderStatus = { notIn: ["DELIVERING", "DELIVERED", "CANCELLED"] };
        }
    }

    // lọc theo trạng thái thanh toán
    if (params.paymentStatus) {
        whereClause.paymentStatus = params.paymentStatus;
    }

    // lọc theo loại đơn hàng
    if (params.orderType) {
        whereClause.orderType = params.orderType;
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
    const orders = await prisma.order.findMany({
        where: whereClause,
        orderBy: {
            createdAt: "desc",
        },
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

    // ============================================= lọc theo đơn hàng do mình tạo / giao =============================================
    if (params.ownByMe === "own") {
        return orders.filter((order) => order.createdBy.id === userId || order.deliveryPerson?.id === userId);
    } else if (params.ownByMe === "notassigned") {
        return orders.filter((order) => order.deliveryPerson?.id === undefined);
    }

    // ============================================= Lọc đơn hàng theo quyền khi filter ownByMe === true =============================================

    // // nếu có quyền update:delivery thì check xem có updata:infor k, nếu k thì filter chỉ đơn được gán.
    // if (hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)
    //     && !hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR)) {
    //     return orders.filter((order) => order.deliveryPersonId === userId);
    // }

    // // nếu có quyền order:create thì filter đơn của chính mình ngoại trừ role có thẩm quyền đủ để update info và update delivery
    // if (hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.CREATE)
    //     && !hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_INFOR)
    //     && !hasPermission(userSession?.user?.permissions, PERMISSIONS.ORDER.UPDATE_DELIVERY)
    // ) {
    //     return orders.filter((order) => order.createdBy.id === userId);
    // }

    return orders;
}

/**
 * lấy toàn bộ đơn hàng từ hệ thống
 * Không áp dụng phân quyền
 * filter: từ khoá, trạng thái đơn, 
 */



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
        return null;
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
 * Lấy danh sách các shipper (User có permission là order:update:delivery) 
 * để hiển thị trong form gán shipper của Điều phối
 * @param userSession Session của người dùng hiện tại
 */
// export async function getShippersList(userSession: any) {
//     // check auth
//     if (!userSession || !userSession.user) {
//         throw new Error("UNAUTHORIZED");
//     }
//     // check permission 
//     requirePermission(userSession, PERMISSIONS.ORDER.UPDATE_DELIVERY);

//     // const permissions = await prisma.permission.findFirst({
//     //     where: {
//     //         code: "order:update:delivery",
//     //     },
//     // });

//     // if (!permissions) {
//     //     throw new Error("PERMISSION_NOT_FOUND");
//     // }

//     // trả về danh sách những user có quyền là order:update:delivery
//     return await prisma.user.findMany({
//         where: {
//             isActive: true,

//         },
//         select: {
//             id: true,
//             name: true,
//             phone_number: true,
//         },
//         orderBy: {
//             name: "asc",
//         },
//     });
// }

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
