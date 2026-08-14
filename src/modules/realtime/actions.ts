import { supabaseAdmin } from "@/lib/supabaseServer";
import { computeChannelToken, computeGlobalChannelToken } from "@/lib/crypto";
import type { NotificationItem, UpdateOrderEvent } from "@/modules/orders/types";
import type { PreparedNotificationRecipient } from "@/modules/notifications/types";

/**
 * Chuyển personal delivery đã persist thành payload chung của Navbar, Toast và inbox.
 * Function chỉ format dữ liệu; không query database và không quyết định recipient.
 */
function formatPreparedNotification(
  recipient: PreparedNotificationRecipient,
): NotificationItem {
  // 1. Lấy snapshot đã được tạo trong transaction
  const { snapshot } = recipient;

  // 2. Trả về payload presentation thống nhất cho client
  return {
    notificationId: recipient.notificationId,
    userId: recipient.userId,
    eventId: recipient.eventId,
    eventCode: recipient.eventCode,
    logId: 0,
    isRead: false,
    createdAt: recipient.createdAt,
    creatorName: snapshot.actorName,
    orderId: snapshot.orderId,
    orderCode: snapshot.orderCode,
    typeNotification: recipient.typeNotification,
    toStatus: snapshot.toStatus,
    toPayment: snapshot.toPayment,
    oldDeliveryPersonName: snapshot.oldDeliveryPersonName ?? undefined,
    newDeliveryPersonName: snapshot.newDeliveryPersonName ?? undefined,
  };
}

/**
 * Điều phối phát realtime sau khi order transaction đã commit thành công.
 * Recipient phải được resolve và persist trước khi truyền vào function này.
 */
export async function broadcastOrderUpdate(
  refreshPayload: UpdateOrderEvent,
  recipients: PreparedNotificationRecipient[],
) {
  const sends: Promise<void>[] = [];

  // 1. Phát một global refresh để các màn hình order đồng bộ dữ liệu
  const globalToken = computeGlobalChannelToken();
  sends.push(sendToChannel(`order_refresh_${globalToken}`, refreshPayload));

  // 2. Phát personal notification đúng theo danh sách đã persist trong transaction
  for (const recipient of recipients) {
    const channelToken = computeChannelToken(recipient.userId);
    const notificationItem = formatPreparedNotification(recipient);

    sends.push(sendToChannel(
      `user_notif_${channelToken}`,
      notificationItem,
    ));
  }

  // 3. Chờ toàn bộ lượt gửi nhưng không để một channel lỗi làm dừng các channel khác
  await Promise.allSettled(sends);
}

/**
 * Gửi một payload đến private Supabase Realtime channel và cleanup đúng một lần.
 */
async function sendToChannel(
  channelName: string,
  item: NotificationItem | UpdateOrderEvent,
): Promise<void> {
  return new Promise<void>((resolve) => {
    let resolved = false;

    // 1. Tạo callback kết thúc có guard để tránh vòng lặp CLOSED/removeChannel
    const done = (reason?: string) => {
      if (resolved) return;
      resolved = true;

      if (reason) {
        console.warn(`[realtime] Channel "${channelName}" done: ${reason}`);
      }

      void supabaseAdmin.removeChannel(channel);
      resolve();
    };

    // 2. Khởi tạo private channel bằng service-role client phía server
    const channel = supabaseAdmin.channel(channelName, {
      config: { private: true },
    });

    // 3. Chỉ gửi payload sau khi subscribe thành công
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        channel.send({
          type: "broadcast",
          event: "order_update",
          payload: item,
        })
          .then(() => done())
          .catch((error) => {
            console.error(`[realtime] send error on "${channelName}":`, error);
            done("send-error");
          });
        return;
      }

      // 4. Kết thúc an toàn khi channel lỗi, timeout hoặc bị đóng
      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        done(status);
      }
    });
  });
}
