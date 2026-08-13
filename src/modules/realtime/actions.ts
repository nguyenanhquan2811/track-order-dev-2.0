import { supabaseAdmin } from "@/lib/supabaseServer"
import { UpdateOrderEvent, OrderStatus, PaymentStatus, TypeNotification, NotificationItem } from "@/modules/orders/types"
import { computeChannelToken, computeGlobalChannelToken } from "@/lib/crypto"
import { prisma } from "@/infrastructure/db";
import { PERMISSIONS } from "@/permissions/registry";

/**
 * @description dùng để gửi thông báo đến các channel tương ứng và lưu vào DB
 * @param payload UpdateOrderEvent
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
        oldDeliveryPerson: { select: { name: true } },
        newDeliveryPerson: { select: { name: true } },
      }
    });
  }

  // Tập hợp các userId cần nhận thông báo
  const targetUserIds = new Set<number>();

  // ================== 2. thiết lập các kênh để gửi thông báo ===================
  // Kênh 1: delivery infor (cho update delivery infor order)
  // Điều kiện: đơn mới OR đổi tài xế OR NO_STOCK
  if (
    payload.typeNotification === TypeNotification.CREATE_ORDER ||
    payload.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON ||
    logOfOrder?.toStatus === OrderStatus.NO_STOCK
  ) {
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

  // Kênh 2: cho người tạo đơn
  if (logOfOrder?.toStatus === OrderStatus.DELIVERED || logOfOrder?.toPayment === PaymentStatus.PAID) {
    targetUserIds.add(payload.createById);
  }

  // Kênh 3: cho tài xế (cả cũ và mới)
  if (
    payload.typeNotification === TypeNotification.UPDATE_DELIVERY_INFO ||
    payload.typeNotification === TypeNotification.UPDATE_DELIVERY_PERSON
  ) {
    if (logOfOrder?.newDeliveryPersonId) {
      targetUserIds.add(logOfOrder.newDeliveryPersonId);
    }

    if (logOfOrder?.oldDeliveryPersonId) {
      targetUserIds.add(logOfOrder.oldDeliveryPersonId);
    }
  }

  // Kênh 4: Payment (chỉ khi thanh toán thay đổi đáng kể)
  const paymentTriggers: PaymentStatus[] = [PaymentStatus.AWAIT_APPROVAL, PaymentStatus.PAID, PaymentStatus.CASH];
  if (
    payload.typeNotification === TypeNotification.UPDATE_PAYMENT_STATUS &&
    logOfOrder?.toPayment &&
    logOfOrder?.toPayment !== logOfOrder?.fromPayment &&
    paymentTriggers.includes(logOfOrder.toPayment)
  ) {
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
    paymentUsers.forEach(u => targetUserIds.add(u.id));
  }

  // Kênh 5: DELETE_ORDER — thêm users trước, sau đó mới loại creator (FIX creator loopback)
  if (payload.typeNotification === TypeNotification.DELETE_ORDER) {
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

  // ================= 3. Loại bỏ người tạo ra action này =================
  if (payload.creator.id) {
    targetUserIds.delete(payload.creator.id);
  }

  // ================= 4. Lưu noti vào DB với snapshot fields =================
  let notificationInfo: {
    id: number,
    userId: number
  }[] = [];

  if (logOfOrder?.id && targetUserIds.size > 0) {
    try {
      const dataToInsert = Array.from(targetUserIds).map(userId => ({
        userId,
        logId: logOfOrder!.id,
        // Điền snapshot fields để notification vẫn đọc được sau khi log bị xóa
        snapshotType: payload.typeNotification,
        snapshotOrderCode: payload.orderCode,
        snapshotActorName: payload.creator.name,
      }));

      await prisma.userNotification.createMany({
        data: dataToInsert,
        skipDuplicates: true,
      });

      // Query lại cả bản ghi vừa tạo và bản ghi đã tồn tại do retry.
      notificationInfo = await prisma.userNotification.findMany({
        where: {
          logId: logOfOrder.id,
          userId: { in: Array.from(targetUserIds) },
        },
        select: {
          id: true,
          userId: true
        }
      });

      console.log(`✓ Đã lưu ${notificationInfo.length} thông báo vào DB.`);
    } catch (dbErr) {
      console.error("Lỗi khi lưu UserNotification vào DB:", dbErr);
    }
  }

  await sendOrderUpdateToRecipients(payload, notificationInfo, logOfOrder);
}

export interface PersistedNotificationRecipient {
  id: number;
  userId: number;
}

/**
 * Phát một event đã được lưu atomically bởi caller. Dùng cho DELETE_ORDER:
 * transaction tạo snapshot recipient và xóa order trước, realtime chỉ chạy sau commit.
 */
export async function broadcastPersistedOrderUpdate(
  payload: UpdateOrderEvent,
  recipients: PersistedNotificationRecipient[],
) {
  await sendOrderUpdateToRecipients(payload, recipients, null);
}

type NotificationLogPayload = {
  id: number;
  toStatus?: string | null;
  toPayment?: string | null;
  oldDeliveryPerson?: { name: string | null } | null;
  newDeliveryPerson?: { name: string | null } | null;
} | null | undefined;

async function sendOrderUpdateToRecipients(
  payload: UpdateOrderEvent,
  recipients: PersistedNotificationRecipient[],
  log: NotificationLogPayload,
) {
  const sends: Promise<void>[] = [];

  const globalToken = computeGlobalChannelToken();
  sends.push(sendToChannel(`order_refresh_${globalToken}`, payload));

  recipients.forEach(({ id: notificationId, userId }) => {
    const channelToken = computeChannelToken(userId);
    sends.push(sendToChannel(
      `user_notif_${channelToken}`,
      formatNotificationItem(notificationId, userId, payload, log),
    ));
  });

  await Promise.allSettled(sends);
}

// formatNotificationItem: dùng để format notification item
function formatNotificationItem(
  notificationId: number,
  userId: number,
  payload: UpdateOrderEvent,
  log: NotificationLogPayload,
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



// sendToChannel: dùng để gửi thông báo đến một channel realtime rồi cleanup.
//
// VẤN ĐỀ GỐC: Supabase client là singleton. Khi gọi removeChannel() bên trong
// subscribe callback, Supabase trigger lại callback với status = 'CLOSED'.
// Nếu handler CLOSED cũng gọi removeChannel() → vòng lặp vô hạn.
//
// FIX: dùng `resolved` flag — đảm bảo cleanup + resolve chỉ chạy ĐÚNG MỘT LẦN
// dù callback được gọi bao nhiêu lần với bất kỳ status nào.
async function sendToChannel(channelName: string, item: NotificationItem | UpdateOrderEvent) {
  return new Promise<void>((resolve) => {
    let resolved = false;

    const done = (reason?: string) => {
      if (resolved) return; // guard: chỉ chạy 1 lần
      resolved = true;
      if (reason) console.warn(`[realtime] Channel "${channelName}" done: ${reason}`);
      supabaseAdmin.removeChannel(channel);
      resolve();
    };

    // Service-role chỉ tồn tại ở server và bypass policy để gửi vào private channel.
    const channel = supabaseAdmin.channel(channelName, {
      config: { private: true },
    });

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channel.send({
          type: "broadcast",
          event: "order_update",
          payload: item,
        })
          .then(() => done())
          .catch((err) => {
            console.error(`[realtime] send error on "${channelName}":`, err);
            done('send-error');
          });
      } else if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        // CLOSED thường được trigger SAU removeChannel() — guard ngăn loop
        done(status);
      }
    });
  });
}

