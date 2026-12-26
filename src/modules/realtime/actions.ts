import { supabaseAdmin } from "@/lib/supabaseServer";
import { computeChannelToken, computeGlobalChannelToken } from "@/lib/crypto";
import type { NotificationItem, UpdateOrderEvent } from "@/modules/orders/types";
import type { PreparedNotificationRecipient } from "@/modules/notifications/types";
import { buildNotificationPresentation } from "@/modules/notifications/presentation";
import { buildNotificationTargetUrl } from "@/modules/notifications/target";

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
    targetUrl: buildNotificationTargetUrl({
      eventCode: recipient.eventCode,
      typeNotification: recipient.typeNotification,
      orderId: snapshot.orderId,
      orderCode: snapshot.orderCode,
      complaintId: snapshot.complaintId,
      rootOrderId: snapshot.rootOrderId,
    }),
    toStatus: snapshot.toStatus,
    toPayment: snapshot.toPayment,
    oldDeliveryPersonName: snapshot.oldDeliveryPersonName ?? undefined,
    newDeliveryPersonName: snapshot.newDeliveryPersonName ?? undefined,
    // Các trường presentation mới chỉ chứa nội dung đã lọc theo quyền của recipient.
    presentation: buildNotificationPresentation(
      recipient.eventCode,
      snapshot,
      recipient.viewerPermissions,
    ),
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

  // 3. Chờ toàn bộ lượt gửi; inbox đã persist nên lỗi realtime không làm mất notification.
  const results = await Promise.allSettled(sends);
  const failures = results.filter((result) => result.status === "rejected");
  if (failures.length > 0) {
    throw new AggregateError(
      failures.map((failure) => failure.reason),
      `Realtime broadcast failed for ${failures.length}/${results.length} channels`,
    );
  }
}

/**
 * Gửi một payload đến private Supabase Realtime channel và cleanup đúng một lần.
 */
async function sendToChannel(
  channelName: string,
  item: NotificationItem | UpdateOrderEvent,
): Promise<void> {
  let lastError: unknown;

  // REST broadcast trả ACK 202 rõ ràng và không cần mở WebSocket cho mỗi recipient.
  // Retry một lần nằm trong cùng Function Invocation.
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const channel = supabaseAdmin.channel(channelName, {
      config: { private: true },
    });
    try {
      const result = await channel.httpSend("order_update", item, { timeout: 5_000 });
      if (result.success) return;
      lastError = new Error(`Realtime HTTP broadcast rejected on attempt ${attempt}`);
    } catch (error) {
      lastError = error;
    } finally {
      await supabaseAdmin.removeChannel(channel).catch(() => undefined);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Realtime broadcast failed for channel "${channelName}"`);
}
