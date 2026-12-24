import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/infrastructure/db";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { resolveOrderListColumns } from "@/lib/authorization/resolve-order-list-columns.server";
import { orderErrors, orderResult } from "../../domain/types";
import {
  isOrderColumnKey,
  normalizeOrderTablePreferenceForSave,
  ORDERS_TABLE_KEY,
  parseOrderTablePreference,
  type OrderTablePreferenceValue,
} from "../../tableColumns";
import { runOrderOperation } from "../runOrderOperation";

const SaveOrderTablePreferenceSchema = z.object({
  hiddenColumns: z.array(z.string().max(64)).max(64),
  columnOrder: z.array(z.string().max(64)).max(64),
}).strict();

export async function saveOrdersTablePreference(input: unknown) {
  return runOrderOperation<OrderTablePreferenceValue>("order.saveTablePreference", async () => {
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.ORDER.LIST_VIEW, undefined);
    const parsed = SaveOrderTablePreferenceSchema.safeParse(input);
    if (!parsed.success) {
      return orderResult.failure(orderErrors.invalidInput("Cấu hình cột chưa hợp lệ."));
    }

    if (
      parsed.data.hiddenColumns.some((key) => !isOrderColumnKey(key)) ||
      parsed.data.columnOrder.some((key) => !isOrderColumnKey(key))
    ) {
      return orderResult.failure(orderErrors.invalidInput("Danh sách cột chứa mục không hợp lệ."));
    }

    const { allowedColumns } = resolveOrderListColumns(actor);
    const existingRow = await prisma.userTablePreference.findUnique({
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
    const existing = existingRow ? parseOrderTablePreference(existingRow) : null;
    const normalized = normalizeOrderTablePreferenceForSave(allowedColumns, parsed.data, existing);

    if (normalized.hiddenColumns.length === 0 && normalized.columnOrder.length === 0) {
      await prisma.userTablePreference.deleteMany({
        where: {
          userId: actor.id,
          tableKey: ORDERS_TABLE_KEY,
        },
      });
    } else {
      await prisma.userTablePreference.upsert({
        where: {
          userId_tableKey: {
            userId: actor.id,
            tableKey: ORDERS_TABLE_KEY,
          },
        },
        update: {
          hiddenColumns: normalized.hiddenColumns,
          columnOrder: normalized.columnOrder,
        },
        create: {
          userId: actor.id,
          tableKey: ORDERS_TABLE_KEY,
          hiddenColumns: normalized.hiddenColumns,
          columnOrder: normalized.columnOrder,
        },
      });
    }

    revalidatePath("/orders");
    return orderResult.success(normalized, "Đã lưu cài đặt cột hiển thị.");
  });
}
