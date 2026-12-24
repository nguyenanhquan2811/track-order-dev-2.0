/**
 * Single source of truth cho danh mục cột và logic tính thứ tự/ẩn hiện của bảng /orders.
 *
 * File thuần (không import server-only, DB hay permission registry) để Server Component,
 * Server Action, query projection và Client Component dùng chung một contract duy nhất.
 */

export const ORDERS_TABLE_KEY = "orders" as const;

export const ORDER_COLUMN_GROUPS = {
  core: "Cốt lõi",
  delivery: "Giao nhận",
  production: "Sản xuất",
  notes: "Ghi chú",
  payment: "Thanh toán",
  admin: "Quản trị",
} as const;

export type OrderColumnGroup = keyof typeof ORDER_COLUMN_GROUPS;

export interface OrderTableColumnDef<K extends string = string> {
  readonly key: K;
  readonly label: string;
  readonly group: OrderColumnGroup;
  readonly locked: boolean;
  readonly desktopWidth: number;
  readonly mobileWidth: number;
}

export const ORDER_TABLE_COLUMNS = [
  { key: "orderCode", label: "Số BH", group: "core", locked: true, desktopWidth: 95, mobileWidth: 85 },
  { key: "customer", label: "Khách hàng", group: "core", locked: true, desktopWidth: 200, mobileWidth: 150 },
  { key: "orderStatus", label: "Trạng thái", group: "core", locked: false, desktopWidth: 135, mobileWidth: 95 },
  { key: "deliveryPerson", label: "Người giao", group: "delivery", locked: false, desktopWidth: 125, mobileWidth: 85 },
  { key: "slaDeadline", label: "Hạn SLA", group: "core", locked: false, desktopWidth: 140, mobileWidth: 100 },
  { key: "cutOrderText", label: "Nội dung lệnh cắt", group: "production", locked: false, desktopWidth: 205, mobileWidth: 145 },
  { key: "requestedSlaText", label: "YC hạn lệnh cắt", group: "production", locked: false, desktopWidth: 145, mobileWidth: 105 },
  { key: "supplier", label: "Nhà cung cấp", group: "production", locked: false, desktopWidth: 150, mobileWidth: 105 },
  { key: "salesNote", label: "Ghi chú bán hàng", group: "notes", locked: false, desktopWidth: 200, mobileWidth: 140 },
  { key: "dispatchNote", label: "Ghi chú điều phối", group: "notes", locked: false, desktopWidth: 200, mobileWidth: 140 },
  { key: "procurementNote", label: "Ghi chú thu mua", group: "notes", locked: false, desktopWidth: 200, mobileWidth: 140 },
  { key: "orderType", label: "Loại đơn", group: "core", locked: false, desktopWidth: 105, mobileWidth: 75 },
  { key: "orderDelivery", label: "Nhận hàng", group: "delivery", locked: false, desktopWidth: 115, mobileWidth: 80 },
  { key: "paymentStatus", label: "Thanh toán", group: "payment", locked: false, desktopWidth: 125, mobileWidth: 90 },
  { key: "createdBy", label: "Người tạo", group: "admin", locked: false, desktopWidth: 120, mobileWidth: 75 },
  { key: "createdAt", label: "Ngày tạo", group: "admin", locked: false, desktopWidth: 140, mobileWidth: 95 },
] as const satisfies readonly OrderTableColumnDef[];

export type OrderColumnKey = (typeof ORDER_TABLE_COLUMNS)[number]["key"];

export interface OrderTablePreferenceValue {
  hiddenColumns: OrderColumnKey[];
  columnOrder: OrderColumnKey[];
}

export const EMPTY_ORDER_TABLE_PREFERENCE: OrderTablePreferenceValue = {
  hiddenColumns: [],
  columnOrder: [],
};

export const ORDER_COLUMN_KEYS: readonly OrderColumnKey[] = ORDER_TABLE_COLUMNS.map((c) => c.key);

const COLUMN_BY_KEY = new Map<OrderColumnKey, (typeof ORDER_TABLE_COLUMNS)[number]>(
  ORDER_TABLE_COLUMNS.map((column) => [column.key, column]),
);

const COLUMN_KEY_SET = new Set<string>(ORDER_COLUMN_KEYS);

export const LOCKED_ORDER_COLUMN_KEYS: readonly OrderColumnKey[] = ORDER_TABLE_COLUMNS
  .filter((column) => column.locked)
  .map((column) => column.key);

export function isOrderColumnKey(value: unknown): value is OrderColumnKey {
  return typeof value === "string" && COLUMN_KEY_SET.has(value);
}

export function getOrderColumnDef(key: OrderColumnKey) {
  return COLUMN_BY_KEY.get(key)!;
}

function dedupeKnownKeys(input: readonly unknown[]): OrderColumnKey[] {
  const seen = new Set<OrderColumnKey>();
  const result: OrderColumnKey[] = [];
  for (const item of input) {
    if (!isOrderColumnKey(item) || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

/** Parse mảng JSON đọc từ DB thành danh sách key hợp lệ (fail-soft cho dữ liệu cũ/lỗi). */
export function parseOrderTablePreference(raw: {
  hiddenColumns?: unknown;
  columnOrder?: unknown;
} | null | undefined): OrderTablePreferenceValue {
  const hiddenRaw = Array.isArray(raw?.hiddenColumns) ? raw.hiddenColumns : [];
  const orderRaw = Array.isArray(raw?.columnOrder) ? raw.columnOrder : [];
  const lockedSet = new Set<OrderColumnKey>(LOCKED_ORDER_COLUMN_KEYS);

  return {
    hiddenColumns: dedupeKnownKeys(hiddenRaw).filter((key) => !lockedSet.has(key)),
    columnOrder: dedupeKnownKeys(orderRaw),
  };
}

/** Danh sách các cột được phép xem theo đúng thứ tự mặc định của catalog. */
export function sortByDefaultOrder(allowedColumns: readonly OrderColumnKey[]): OrderColumnKey[] {
  const allowedSet = new Set<OrderColumnKey>(allowedColumns);
  return ORDER_COLUMN_KEYS.filter((key) => allowedSet.has(key));
}

/**
 * Thứ tự hiệu lực của toàn bộ cột được phép xem:
 * - Cột `locked` luôn ghim ở đầu theo thứ tự chuẩn của catalog.
 * - Các cột được phép nằm trong `columnOrder` giữ đúng thứ tự user đã chọn.
 * - Các cột được phép mới thêm / chưa có trong `columnOrder` nối ở cuối theo thứ tự mặc định.
 */
export function resolveOrderedAllowedColumns(
  allowedColumns: readonly OrderColumnKey[],
  preference: OrderTablePreferenceValue,
): OrderColumnKey[] {
  const defaultOrdered = sortByDefaultOrder(allowedColumns);
  const allowedSet = new Set<OrderColumnKey>(defaultOrdered);
  const lockedSet = new Set<OrderColumnKey>(LOCKED_ORDER_COLUMN_KEYS);

  const pinned = defaultOrdered.filter((key) => lockedSet.has(key));
  const preferredMovable: OrderColumnKey[] = [];
  const placed = new Set<OrderColumnKey>(pinned);

  for (const key of preference.columnOrder) {
    if (!allowedSet.has(key) || lockedSet.has(key) || placed.has(key)) continue;
    placed.add(key);
    preferredMovable.push(key);
  }

  const remainingMovable = defaultOrdered.filter((key) => !placed.has(key));
  return [...pinned, ...preferredMovable, ...remainingMovable];
}

/** Danh sách các cột thực tế hiển thị trên bảng sau khi áp dụng ẩn/hiện & khóa. */
export function resolveVisibleOrderColumns(
  allowedColumns: readonly OrderColumnKey[],
  preference: OrderTablePreferenceValue,
): OrderColumnKey[] {
  const lockedSet = new Set<OrderColumnKey>(LOCKED_ORDER_COLUMN_KEYS);
  const hiddenSet = new Set<OrderColumnKey>(
    preference.hiddenColumns.filter((key) => !lockedSet.has(key)),
  );
  return resolveOrderedAllowedColumns(allowedColumns, preference).filter(
    (key) => lockedSet.has(key) || !hiddenSet.has(key),
  );
}

/** So sánh 2 cấu hình cột có tạo ra cùng thứ tự & trạng thái ẩn/hiện trong phạm vi cột được phép hay không. */
export function areOrderTablePreferencesEqual(
  allowedColumns: readonly OrderColumnKey[],
  a: OrderTablePreferenceValue,
  b: OrderTablePreferenceValue,
): boolean {
  const orderA = resolveOrderedAllowedColumns(allowedColumns, a);
  const orderB = resolveOrderedAllowedColumns(allowedColumns, b);
  if (orderA.length !== orderB.length || orderA.some((key, idx) => key !== orderB[idx])) {
    return false;
  }
  const visibleA = resolveVisibleOrderColumns(allowedColumns, a);
  const visibleB = resolveVisibleOrderColumns(allowedColumns, b);
  return visibleA.length === visibleB.length && visibleA.every((key, idx) => key === visibleB[idx]);
}

export function isDefaultOrderTablePreference(
  allowedColumns: readonly OrderColumnKey[],
  preference: OrderTablePreferenceValue,
): boolean {
  return areOrderTablePreferencesEqual(allowedColumns, preference, EMPTY_ORDER_TABLE_PREFERENCE);
}

/**
 * Chuẩn hóa payload trước khi ghi DB:
 * - Bỏ key lạ, trùng, bỏ cột `locked` khỏi `hiddenColumns`.
 * - Giữ lại lựa chọn của các cột tạm thời ngoài `allowedColumns` từ preference cũ
 *   để nếu quyền được cấp lại sau này, user không mất bố cục đã chỉnh.
 * - Khi phạm vi cột được phép trở về đúng mặc định, bỏ phần order/hidden của các cột đó.
 */
export function normalizeOrderTablePreferenceForSave(
  allowedColumns: readonly OrderColumnKey[],
  next: { hiddenColumns: readonly unknown[]; columnOrder: readonly unknown[] },
  existing?: OrderTablePreferenceValue | null,
): OrderTablePreferenceValue {
  const defaultOrdered = sortByDefaultOrder(allowedColumns);
  const allowedSet = new Set<OrderColumnKey>(defaultOrdered);
  const lockedSet = new Set<OrderColumnKey>(LOCKED_ORDER_COLUMN_KEYS);

  const sanitizedNext: OrderTablePreferenceValue = {
    hiddenColumns: dedupeKnownKeys(next.hiddenColumns).filter(
      (key) => allowedSet.has(key) && !lockedSet.has(key),
    ),
    columnOrder: resolveOrderedAllowedColumns(defaultOrdered, {
      hiddenColumns: [],
      columnOrder: dedupeKnownKeys(next.columnOrder).filter((key) => allowedSet.has(key)),
    }).filter((key) => !lockedSet.has(key)),
  };

  const defaultMovable = defaultOrdered.filter((key) => !lockedSet.has(key));
  const isDefaultMovableOrder =
    sanitizedNext.columnOrder.length === defaultMovable.length &&
    sanitizedNext.columnOrder.every((key, idx) => key === defaultMovable[idx]);

  const preservedHidden = (existing?.hiddenColumns ?? []).filter(
    (key) => !allowedSet.has(key) && !lockedSet.has(key),
  );
  const preservedOrder = (existing?.columnOrder ?? []).filter(
    (key) => !allowedSet.has(key) && !lockedSet.has(key),
  );

  return {
    hiddenColumns: [...sanitizedNext.hiddenColumns, ...preservedHidden],
    columnOrder: isDefaultMovableOrder
      ? preservedOrder
      : [...sanitizedNext.columnOrder, ...preservedOrder],
  };
}
