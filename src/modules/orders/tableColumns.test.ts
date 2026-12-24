import { describe, expect, it } from "vitest";
import {
  EMPTY_ORDER_TABLE_PREFERENCE,
  isDefaultOrderTablePreference,
  normalizeOrderTablePreferenceForSave,
  ORDER_COLUMN_KEYS,
  parseOrderTablePreference,
  resolveOrderedAllowedColumns,
  resolveVisibleOrderColumns,
  type OrderColumnKey,
} from "./tableColumns";

const SAMPLE_ALLOWED: OrderColumnKey[] = [
  "orderCode",
  "customer",
  "orderStatus",
  "slaDeadline",
  "supplier",
  "cutOrderText",
  "salesNote",
];

describe("order table column preference helpers", () => {
  it("parses valid keys, dedupes, drops unknown keys, and never hides locked columns", () => {
    const parsed = parseOrderTablePreference({
      hiddenColumns: ["orderCode", "customer", "salesNote", "salesNote", "bogus"],
      columnOrder: ["supplier", "bogus", "supplier", "orderStatus"],
    });
    expect(parsed).toEqual({
      hiddenColumns: ["salesNote"],
      columnOrder: ["supplier", "orderStatus"],
    });
  });

  it("pins locked columns first and appends newly allowed columns in default order", () => {
    const ordered = resolveOrderedAllowedColumns(SAMPLE_ALLOWED, {
      hiddenColumns: [],
      columnOrder: ["salesNote", "orderCode", "supplier"],
    });
    expect(ordered).toEqual([
      "orderCode",
      "customer",
      "salesNote",
      "supplier",
      "orderStatus",
      "slaDeadline",
      "cutOrderText",
    ]);
  });

  it("ignores disallowed keys on read without losing locked or allowed columns", () => {
    const visible = resolveVisibleOrderColumns(SAMPLE_ALLOWED, {
      hiddenColumns: ["paymentStatus", "salesNote", "orderCode"],
      columnOrder: ["paymentStatus", "cutOrderText", "supplier"],
    });
    expect(visible).toEqual([
      "orderCode",
      "customer",
      "cutOrderText",
      "supplier",
      "orderStatus",
      "slaDeadline",
    ]);
  });

  it("detects default state even when raw order lists disallowed keys", () => {
    expect(
      isDefaultOrderTablePreference(SAMPLE_ALLOWED, {
        hiddenColumns: ["paymentStatus"],
        columnOrder: ["paymentStatus", "orderStatus", "slaDeadline"],
      }),
    ).toBe(true);
    expect(
      isDefaultOrderTablePreference(SAMPLE_ALLOWED, EMPTY_ORDER_TABLE_PREFERENCE),
    ).toBe(true);
  });

  it("preserves previously saved preferences for temporarily disallowed columns on save", () => {
    const normalized = normalizeOrderTablePreferenceForSave(
      SAMPLE_ALLOWED,
      {
        hiddenColumns: ["salesNote", "orderCode"],
        columnOrder: ["supplier", "orderStatus"],
      },
      {
        hiddenColumns: ["paymentStatus"],
        columnOrder: ["paymentStatus", "createdAt"],
      },
    );

    expect(normalized.hiddenColumns).toEqual(["salesNote", "paymentStatus"]);
    expect(normalized.columnOrder).toEqual([
      "supplier",
      "orderStatus",
      "slaDeadline",
      "cutOrderText",
      "salesNote",
      "paymentStatus",
      "createdAt",
    ]);
  });

  it("clears movable order when saved back to default and preserves locked columns", () => {
    const normalized = normalizeOrderTablePreferenceForSave(
      ORDER_COLUMN_KEYS,
      {
        hiddenColumns: [],
        columnOrder: [...ORDER_COLUMN_KEYS],
      },
      null,
    );
    expect(normalized).toEqual({ hiddenColumns: [], columnOrder: [] });
  });
});
