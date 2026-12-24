import "server-only";

import { prisma } from "@/infrastructure/db";
import type { Actor } from "@/modules/authz/domain/actor";
import {
  EMPTY_ORDER_TABLE_PREFERENCE,
  ORDERS_TABLE_KEY,
  parseOrderTablePreference,
  type OrderTablePreferenceValue,
} from "../../tableColumns";

/** Đọc cấu hình cột bảng /orders của người dùng; chưa chỉnh gì trả về rỗng (mặc định). */
export async function getOrdersTablePreference(actor: Actor): Promise<OrderTablePreferenceValue> {
  if (!actor.isActive || actor.id <= 0) return EMPTY_ORDER_TABLE_PREFERENCE;

  const row = await prisma.userTablePreference.findUnique({
    where: {
      userId_tableKey: {
        userId: actor.id,
        tableKey: ORDERS_TABLE_KEY,
      },
    },
    select: {
      hiddenColumns: true,
      columnOrder: true,
    },
  });

  if (!row) return EMPTY_ORDER_TABLE_PREFERENCE;
  return parseOrderTablePreference(row);
}
