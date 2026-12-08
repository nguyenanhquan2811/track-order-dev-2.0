import "server-only";

import type { Order, Prisma } from "@prisma/client";
import { orderErrors, orderResult, type OrderOperationResult } from "../../domain/types";

/**
 * Khoá row order trong thời gian rất ngắn của transaction lưu dữ liệu.
 * Đây không phải pessimistic lock trong suốt lúc người dùng nhập form; nó chỉ
 * đảm bảo snapshot dùng để authorize/validate/audit không đổi giữa read và write.
 */
export async function lockOrderForMutation(
  tx: Prisma.TransactionClient,
  orderId: number,
): Promise<Order | null> {
  const locked = await tx.$queryRaw<Array<{ id: number }>>`
    SELECT "id"
    FROM "orders"
    WHERE "id" = ${orderId}
    FOR UPDATE
  `;
  if (locked.length === 0) return null;
  return tx.order.findUnique({ where: { id: orderId } });
}

/** Both legacy status and production use the locked Order snapshot as their first write. */
export async function compareAndSwapOrder(
  tx: Prisma.TransactionClient,
  order: Pick<Order, "id" | "version">,
  data: Omit<Prisma.OrderUncheckedUpdateManyInput, "id" | "version">,
): Promise<boolean> {
  const result = await tx.order.updateMany({
    where: { id: order.id, version: order.version },
    data: { ...data, version: { increment: 1 } },
  });
  return result.count === 1;
}

/**
 * Mọi write cuối cùng vẫn dùng id + version. Khi version client đã cũ, command
 * chỉ được rebase lên version mới nếu đúng các field thuộc intent vẫn khớp với
 * snapshot mà người dùng đã nhìn thấy/chấp nhận.
 */
export function resolveOrderMutationVersion({
  currentVersion,
  requestedVersion,
  semanticSnapshotMatches,
}: {
  currentVersion: number;
  requestedVersion: number;
  semanticSnapshotMatches: boolean;
}): OrderOperationResult<number> {
  if (currentVersion === requestedVersion || semanticSnapshotMatches) {
    return orderResult.success(currentVersion, "Phiên bản đơn hàng hợp lệ.");
  }
  return orderResult.failure(orderErrors.versionConflict());
}

export function hasOwn<T extends object>(value: T | undefined, key: PropertyKey): boolean {
  return value !== undefined && Object.prototype.hasOwnProperty.call(value, key);
}
