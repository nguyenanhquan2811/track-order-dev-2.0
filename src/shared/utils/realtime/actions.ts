import { supabaseBroadcast } from "@/lib/supabaseServer"
import { UpdateOrderEvent, OrderStatus, PaymentStatus, TypeNotification, NotificationItem } from "@/modules/orders/types"

// sendToChannel: dùng để gửi thông báo đến các channel realtime
async function sendToChannel(channelName: string, item: NotificationItem | UpdateOrderEvent) {
  return new Promise<void>((resolve) => {
    const channel = supabaseBroadcast.channel(channelName);

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channel.send({
          type: "broadcast",
          event: "order_update",
          payload: item,
        }).then(() => {
          supabaseBroadcast.removeChannel(channel);
          resolve();
        }).catch((err) => {
          console.error(`Error sending to channel ${channelName}:`, err);
          supabaseBroadcast.removeChannel(channel);
          resolve();
        });
      }
      // handle remove channel khi subscribe lỗi thì đóng kết nối
      else if (status === 'CHANNEL_ERROR') {
        supabaseBroadcast.removeChannel(channel);
        resolve();
      }
    });
  });
}

import { prisma } from "@/infrastructure/db";
import { PERMISSIONS } from "@/permissions/registry";

/**
 * @description dùng để gửi thông báo đến các channel tương ứng và lưu vào DB
 * @param payload
 */
export async function broadcastOrderUpdate(payload: UpdateOrderEvent) {
  // === 1. lấy thông tin log của order này để gắn vào UserNotification ===
  let logOfOrder: Awaited<ReturnType<typeof prisma.orderStatusLog.findFirst<{
    include: { oldDeliveryPerson: { select: { name: true } }; newDeliveryPerson: { select: { name: true } } }
  }>>> | null = null;

  if (payload.logId) {
    logOfOrder = await prisma.orderStatusLog.findFirst({
      where: { id: payload.logId },
      include: {
        oldDeliveryPerson: { select: { name: true } },  // tên của người giao hàng cũ
        newDeliveryPerson: { select: { name: true } },  // tên của người giao hàng mới
      }
    });
  }

  // Tập hợp các userId cần nhận thông báo để ghi vào DB (dùng Set để tránh trùng lặp)
  const targetUserIds = new Set<number>();
  // Mỗi channel: subscribe → send → unsubscribe (stateless per call)
  const sends: Promise<void>[] = [];

  // === 2. thiết lập các kênh để gửi thông báo ===



  // Kênh 1: Global (cho điều phối/infor group)
  // Điều kiện: đơn mới OR đổi tài xế OR NO_STOCK
  if (
    payload.typeNotification === TypeNotification.CREATE_ORDER ||
    payload.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON ||
    logOfOrder?.toStatus === OrderStatus.NO_STOCK
  ) {
    // sends.push(sendToChannel('order_updates_delivery_infor', payload));
    // console.log("- send delivery infor!");

    // Thêm các user có quyền order:update:infor vào danh sách nhận, trừ chính mình
    const globalUsers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          rolePermissions: {
            some: {
              permission: { code: PERMISSIONS.ORDER.UPDATE_INFOR }
            }
          }
        },
      },
      select: { id: true }
    });
    globalUsers.forEach(u => targetUserIds.add(u.id));
  }

  // Kênh 2: Sales personal (cho người tạo đơn)
  // Điều kiện: nhận noti đã giao, thanh toán thành công cho những đơn mình tạo.
  if (logOfOrder?.toStatus === OrderStatus.DELIVERED || logOfOrder?.toPayment === PaymentStatus.PAID) {
    // sends.push(sendToChannel(`order_updates_sales_${payload.createById}`, payload));
    // console.log(`- send sales to ${payload.createById}`);
    targetUserIds.add(payload.createById);
  }

  // Kênh 3: Driver personal (cho tài xế) 
  // Điều kiện: nhận noti khi được gán đơn, huỷ gán và có cập nhật thông tin giao hàng.
  let deleteTargetBeforeSaveDB = false;
  if (
    payload.typeNotification === TypeNotification.UPDATE_DELIVERY_INFO ||
    payload.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON
  ) {
    const currentDeliveryPersonId = logOfOrder?.newDeliveryPersonId || logOfOrder?.oldDeliveryPersonId;
    // gửi thông báo cho tài xế hiện tại
    if (currentDeliveryPersonId) {
      // sends.push(sendToChannel(`order_updates_driver_${currentDeliveryPersonId}`, payload));
      // console.log(`- send current driver to ${currentDeliveryPersonId}`);
      targetUserIds.add(currentDeliveryPersonId);
    }

    // thêm tài xế mới vào danh sách nhận thông báo
    if (
      payload.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON
      && logOfOrder?.newDeliveryPersonId
    ) {
      targetUserIds.add(logOfOrder.newDeliveryPersonId);

      // xóa tài xế cũ khỏi danh sách nhận thông báo, gửi thông báo hủy gán trước khi xoá
      if (logOfOrder?.oldDeliveryPersonId) {


        // đánh dấu là sẽ xoá target user 
        deleteTargetBeforeSaveDB = true;
      }
    }
  }

  // Kênh 4: Payment (chỉ khi thanh toán thay đổi đáng kể)
  const paymentTriggers: PaymentStatus[] = [PaymentStatus.AWAIT_APPROVAL, PaymentStatus.PAID, PaymentStatus.CASH];
  if (
    payload.typeNotification === TypeNotification.UPDATE_PAYMENT_STATUS &&
    logOfOrder?.toPayment &&                                   // có trạng thái thanh toán mới
    logOfOrder?.toPayment !== logOfOrder?.fromPayment &&        // trạng thái thanh toán thay đổi
    paymentTriggers.includes(logOfOrder.toPayment)              // trạng thái thanh toán là một trong các trạng thái cần gửi
  ) {
    // sends.push(sendToChannel('order_updates_payment', payload));
    // console.log("- send payment!");

    // Thêm các user có quyền payment:approve vào danh sách nhận
    const paymentUsers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          rolePermissions: {
            some: {
              permission: { code: PERMISSIONS.PAYMENT.APPROVE }
            }
          }
        }
      },
      select: { id: true }
    });
    // add những người có quyền payment:approve vào danh sách nhận thông báo
    paymentUsers.forEach(u => targetUserIds.add(u.id));
  }

  // === 3. Loại bỏ người tạo ra action này (không tự gửi thông báo cho chính mình) ===
  if (payload.creator.id) {
    targetUserIds.delete(payload.creator.id);
  }

  // === 4. Lưu noti vào DB === 
  let notificationInfo: {
    id: number,
    userId: number
  }[] = []; //tránh crash khi create fail
  if (
    logOfOrder?.id &&
    targetUserIds.size > 0
  ) {
    try {
      const dataToInsert = Array.from(targetUserIds).map(userId => ({
        userId,
        logId: logOfOrder.id,
      }));
      // createMany nhưng return về tất cả các bản ghi được tạo ra
      notificationInfo = (await prisma.userNotification.createManyAndReturn({
        data: dataToInsert,
        skipDuplicates: true,
        select: {
          id: true,
          userId: true
        }
      }));

      console.log(`✓ Đã lưu ${dataToInsert.length} thông báo vào DB.`);
    } catch (dbErr) {
      console.error("Lỗi khi lưu UserNotification vào DB:", dbErr);
    }
  }
  // logId === undefined: tức là đơn hàng đã bị xoá
  else if (logOfOrder?.id === undefined
    && payload.typeNotification === TypeNotification.DELETE_ORDER) {
    // gửi thông báo đơn hàng đã xoá tới tất cả users liên quan đến đơn hàng đó.
    const deleteUsers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          rolePermissions: {
            some: {
              permission: { code: PERMISSIONS.ORDER.UPDATE_INFOR },
            }
          }
        },
      },
      select: { id: true }
    });
    deleteUsers.forEach(u => targetUserIds.add(u.id));
  }

  // === 5. gửi thông báo đến các kênh song song ===

  // Hàm helper: tạo NotificationItem cho một userId cụ thể
  const buildItem = (userId: number): NotificationItem =>
    formatNotificationItem(notificationInfo.find(n => n.userId === userId)?.id as number, userId, payload, logOfOrder);

  // 1. Kênh global realtime: để cập nhật toàn bộ thay đổi realtime và tính năng refresh lại toàn bộ dữ liệu.
  // Điều kiện: luôn gửi khi có thay đổi realtime gửi tất cả các user đã lưu.

  sends.push(sendToChannel('order_updates_realtime', payload));
  console.log("🔊 - send realtime!");

  // 2. Gửi thông báo huỷ gán cho delivery person cũ
  if (deleteTargetBeforeSaveDB && logOfOrder?.oldDeliveryPersonId) {
    if (logOfOrder.oldDeliveryPersonId !== payload.creator.id) {
      sends.push(sendToChannel(`user_notifications_${logOfOrder.oldDeliveryPersonId}`, buildItem(logOfOrder.oldDeliveryPersonId)));
      console.log(`🔊 - send cancel assign old driver to ${logOfOrder.oldDeliveryPersonId} == ${payload.typeNotification}`);
    }
    targetUserIds.delete(logOfOrder?.oldDeliveryPersonId as number);
    console.log(`❌ - Đã xoá delivery person cũ khỏi danh sách nhận thông báo ${logOfOrder?.oldDeliveryPersonId}`);
  }

  // 3. Gửi thông báo đến các user cụ thể (dựa vào targetUserIds)
  targetUserIds.forEach(userId => {
    sends.push(sendToChannel(`user_notifications_${userId}`, buildItem(userId)));
    console.log("🔊 - send to userId: ", userId);
  });



  // === 6. Gửi noti đến các kênh song song, không fail toàn bộ nếu 1 kênh lỗi ===
  await Promise.allSettled(sends);
}

function formatNotificationItem(
  notificationId: number,
  userId: number,
  payload: UpdateOrderEvent,
  log: {
    id: number;
    toStatus?: string | null;
    toPayment?: string | null;
    oldDeliveryPerson?: { name: string | null } | null;
    newDeliveryPerson?: { name: string | null } | null;
  } | null | undefined
): NotificationItem {

  return {
    notificationId: notificationId,
    userId,
    logId: log?.id ?? 0,
    isRead: false,
    createdAt: new Date(),
    creatorName: payload.creator.name,
    orderId: payload.orderId,
    orderCode: payload.orderCode,
    typeNotification: payload.typeNotification,
    toStatus: (log?.toStatus ?? null) as OrderStatus | null,
    toPayment: (log?.toPayment ?? null) as PaymentStatus | null,
    oldDeliveryPersonName: log?.oldDeliveryPerson?.name ?? undefined,
    newDeliveryPersonName: log?.newDeliveryPerson?.name ?? undefined,
  };
}
