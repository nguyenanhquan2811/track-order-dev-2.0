"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Lock,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Portal } from "@/shared/components/Portal";
import {
  EMPTY_ORDER_TABLE_PREFERENCE,
  getOrderColumnDef,
  isDefaultOrderTablePreference,
  ORDER_COLUMN_GROUPS,
  resolveOrderedAllowedColumns,
  type OrderColumnKey,
  type OrderTablePreferenceValue,
} from "@/modules/orders/tableColumns";
import styles from "./OrderColumnsPanel.module.css";

interface OrderColumnsPanelProps {
  open: boolean;
  allowedColumns: readonly OrderColumnKey[];
  savedPreference: OrderTablePreferenceValue;
  draftPreference: OrderTablePreferenceValue;
  isDirty: boolean;
  isSaving: boolean;
  saveError: string | null;
  onOpen: () => void;
  onCancel: () => void;
  onDraftChange: (next: OrderTablePreferenceValue) => void;
  onSave: () => void;
}

interface PopoverStyle {
  top: number;
  right: number;
  maxHeight: number;
}

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [breakpoint]);

  return isMobile;
}

export function OrderColumnsPanel({
  open,
  allowedColumns,
  savedPreference,
  draftPreference,
  isDirty,
  isSaving,
  saveError,
  onOpen,
  onCancel,
  onDraftChange,
  onSave,
}: OrderColumnsPanelProps) {
  const isMobile = useIsMobile();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<OrderColumnKey, HTMLDivElement>>(new Map());
  const [popoverStyle, setPopoverStyle] = useState<PopoverStyle | null>(null);

  // Drag state (Pointer Events hỗ trợ mượt cả chuột Desktop lẫn cảm ứng Mobile)
  const [draggingKey, setDraggingKey] = useState<OrderColumnKey | null>(null);
  const [draggingFromIndex, setDraggingFromIndex] = useState<number>(-1);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const activeDragRef = useRef<{
    pointerId: number;
    key: OrderColumnKey;
    fromIndex: number;
    lastClientY: number;
    anchorOffsetY: number;
  } | null>(null);
  const dropIndexRef = useRef<number | null>(null);

  const orderedAllowed = useMemo(
    () => resolveOrderedAllowedColumns(allowedColumns, draftPreference),
    [allowedColumns, draftPreference],
  );
  const lockedColumns = useMemo(
    () => orderedAllowed.filter((key) => getOrderColumnDef(key).locked),
    [orderedAllowed],
  );
  const movableColumns = useMemo(
    () => orderedAllowed.filter((key) => !getOrderColumnDef(key).locked),
    [orderedAllowed],
  );
  const hiddenSet = useMemo(
    () => new Set<OrderColumnKey>(draftPreference.hiddenColumns),
    [draftPreference.hiddenColumns],
  );
  const savedHiddenCount = useMemo(
    () => savedPreference.hiddenColumns.filter((key) => allowedColumns.includes(key)).length,
    [allowedColumns, savedPreference.hiddenColumns],
  );
  const isCustomized = useMemo(
    () => !isDefaultOrderTablePreference(allowedColumns, savedPreference),
    [allowedColumns, savedPreference],
  );
  const isDraftDefault = useMemo(
    () => isDefaultOrderTablePreference(allowedColumns, draftPreference),
    [allowedColumns, draftPreference],
  );
  const visibleCount = useMemo(
    () =>
      orderedAllowed.filter((key) => getOrderColumnDef(key).locked || !hiddenSet.has(key)).length,
    [hiddenSet, orderedAllowed],
  );

  // Tính vị trí Popover (Desktop) tránh tràn viewport & không bị overflow:hidden cắt
  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || isMobile) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 12;
    const gap = 8;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;

    if (spaceBelow < 280 && spaceAbove > spaceBelow) {
      const maxHeight = Math.max(240, Math.min(540, spaceAbove));
      setPopoverStyle({
        top: Math.max(margin, rect.top - gap - maxHeight),
        right: Math.max(margin, window.innerWidth - rect.right),
        maxHeight,
      });
    } else {
      setPopoverStyle({
        top: rect.bottom + gap,
        right: Math.max(margin, window.innerWidth - rect.right),
        maxHeight: Math.max(240, Math.min(540, spaceBelow)),
      });
    }
  }, [isMobile]);

  useLayoutEffect(() => {
    if (!open || isMobile) return;
    updatePopoverPosition();
    window.addEventListener("resize", updatePopoverPosition);
    window.addEventListener("scroll", updatePopoverPosition, true);
    return () => {
      window.removeEventListener("resize", updatePopoverPosition);
      window.removeEventListener("scroll", updatePopoverPosition, true);
    };
  }, [isMobile, open, updatePopoverPosition]);

  // Đóng panel bằng Esc (hủy thay đổi chưa lưu)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) {
        event.preventDefault();
        onCancel();
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isSaving, onCancel, open]);

  // Khóa cuộn trang nền khi mở Bottom Sheet trên mobile
  useEffect(() => {
    if (!open || !isMobile) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isMobile, open]);

  const setRowRef = useCallback(
    (key: OrderColumnKey) => (element: HTMLDivElement | null) => {
      if (element) rowRefs.current.set(key, element);
      else rowRefs.current.delete(key);
    },
    [],
  );

  const toggleColumn = useCallback(
    (key: OrderColumnKey) => {
      if (getOrderColumnDef(key).locked || isSaving) return;
      const nextHidden = new Set<OrderColumnKey>(draftPreference.hiddenColumns);
      if (nextHidden.has(key)) nextHidden.delete(key);
      else nextHidden.add(key);
      onDraftChange({
        ...draftPreference,
        hiddenColumns: [...nextHidden],
      });
    },
    [draftPreference, isSaving, onDraftChange],
  );

  const moveColumn = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (isSaving || fromIndex === toIndex || toIndex < 0 || toIndex >= movableColumns.length) {
        return;
      }
      const nextMovable = [...movableColumns];
      const [moved] = nextMovable.splice(fromIndex, 1);
      if (!moved) return;
      nextMovable.splice(toIndex, 0, moved);
      onDraftChange({
        ...draftPreference,
        columnOrder: [...lockedColumns, ...nextMovable],
      });
    },
    [draftPreference, isSaving, lockedColumns, movableColumns, onDraftChange],
  );

  const handleResetToDefault = useCallback(() => {
    if (isSaving) return;
    onDraftChange(EMPTY_ORDER_TABLE_PREFERENCE);
  }, [isSaving, onDraftChange]);

  const computeDropIndex = useCallback(
    (clientY: number, draggedKey: OrderColumnKey): number => {
      let target = 0;
      for (let idx = 0; idx < movableColumns.length; idx += 1) {
        const key = movableColumns[idx]!;
        if (key === draggedKey) {
          target = idx + 1;
          continue;
        }
        const el = rowRefs.current.get(key);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientY > rect.top + rect.height / 2) {
          target = idx + 1;
        } else {
          return idx;
        }
      }
      return target;
    },
    [movableColumns],
  );

  const resetDragState = useCallback(() => {
    activeDragRef.current = null;
    dropIndexRef.current = null;
    setDraggingKey(null);
    setDraggingFromIndex(-1);
    setDragOffsetY(0);
    setDropIndex(null);
  }, []);

  const handlePointerDownHandle = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, key: OrderColumnKey, index: number) => {
      if (isSaving) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);

      const scrollContainer = scrollAreaRef.current;
      const scrollTop = scrollContainer?.scrollTop ?? 0;
      activeDragRef.current = {
        pointerId: event.pointerId,
        key,
        fromIndex: index,
        lastClientY: event.clientY,
        anchorOffsetY: event.clientY + scrollTop,
      };
      dropIndexRef.current = index;
      setDraggingKey(key);
      setDraggingFromIndex(index);
      setDragOffsetY(0);
      setDropIndex(index);
    },
    [isSaving],
  );

  const handlePointerMoveHandle = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const drag = activeDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      drag.lastClientY = event.clientY;

      // Auto-scroll nhẹ khi kéo gần mép trên/dưới danh sách
      const container = scrollAreaRef.current;
      if (container) {
        const bounds = container.getBoundingClientRect();
        const edgeThreshold = 42;
        if (event.clientY < bounds.top + edgeThreshold) {
          container.scrollTop -= 10;
        } else if (event.clientY > bounds.bottom - edgeThreshold) {
          container.scrollTop += 10;
        }
        const scrollTop = container.scrollTop;
        setDragOffsetY(event.clientY + scrollTop - drag.anchorOffsetY);
      }

      const nextDropIndex = computeDropIndex(event.clientY, drag.key);
      if (nextDropIndex !== dropIndexRef.current) {
        dropIndexRef.current = nextDropIndex;
        setDropIndex(nextDropIndex);
      }
    },
    [computeDropIndex],
  );

  const handlePointerEndHandle = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const drag = activeDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Bỏ qua nếu pointer capture đã tự giải phóng.
      }

      const rawDrop = dropIndexRef.current;
      const fromIndex = drag.fromIndex;
      resetDragState();

      if (rawDrop === null || event.type === "pointercancel") return;
      const toIndex = rawDrop > fromIndex ? rawDrop - 1 : rawDrop;
      if (toIndex !== fromIndex) {
        moveColumn(fromIndex, toIndex);
      }
    },
    [moveColumn, resetDragState],
  );

  const handleCloseAttempt = useCallback(() => {
    if (isSaving) return;
    resetDragState();
    onCancel();
  }, [isSaving, onCancel, resetDragState]);

  const totalAllowed = allowedColumns.length;
  const hiddenBadgeText = savedHiddenCount > 0 ? `${totalAllowed - savedHiddenCount}/${totalAllowed}` : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.triggerBtn} ${open ? styles.triggerBtnActive : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? handleCloseAttempt() : onOpen())}
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>Cột hiển thị</span>
        {hiddenBadgeText ? (
          <span className={styles.triggerBadge}>{hiddenBadgeText}</span>
        ) : isCustomized ? (
          <span className={styles.triggerDot} aria-label="Đã tùy chỉnh thứ tự cột" />
        ) : null}
      </button>

      {open && (
        <Portal>
          <div
            className={isMobile ? styles.backdrop : styles.popoverBackdrop}
            onClick={handleCloseAttempt}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tùy chỉnh cột bảng đơn hàng"
            className={styles.panel}
            style={
              !isMobile && popoverStyle
                ? {
                    top: `${popoverStyle.top}px`,
                    right: `${popoverStyle.right}px`,
                    maxHeight: `${popoverStyle.maxHeight}px`,
                  }
                : undefined
            }
          >
            <div className={styles.sheetGrabber} aria-hidden="true" />

            <div className={styles.header}>
              <div className={styles.headerText}>
                <h2 className={styles.title}>Tùy chỉnh cột bảng</h2>
                <p className={styles.subtitle}>
                  Đang xem {visibleCount}/{totalAllowed} cột được phép
                  {isDirty ? " · Chưa lưu" : ""}
                </p>
              </div>
              <button
                type="button"
                className={styles.closeBtn}
                onClick={handleCloseAttempt}
                disabled={isSaving}
                aria-label="Đóng bảng tùy chỉnh cột"
              >
                <X size={17} />
              </button>
            </div>

            <p className={styles.hint}>
              Bật/tắt để ẩn hiện · Kéo biểu tượng ⋮⋮ hoặc dùng ↑ ↓ để đổi vị trí
            </p>

            <div ref={scrollAreaRef} className={styles.scrollArea}>
              <div className={styles.sectionLabel}>Cột cố định</div>
              {lockedColumns.map((key) => {
                const def = getOrderColumnDef(key);
                return (
                  <div key={key} className={`${styles.row} ${styles.rowLocked}`}>
                    <span className={styles.lockIcon} aria-hidden="true">
                      <Lock size={14} />
                    </span>
                    <label className={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        className={styles.checkbox}
                        checked
                        disabled
                        readOnly
                      />
                      <span className={styles.labelGroup}>
                        <span className={styles.colName}>{def.label}</span>
                        <span className={styles.colGroupTag}>{ORDER_COLUMN_GROUPS[def.group]}</span>
                      </span>
                    </label>
                    <span className={styles.lockedTag}>Cố định</span>
                  </div>
                );
              })}

              <div className={styles.divider} role="separator" />
              <div className={styles.sectionLabel}>Cột tùy chỉnh (kéo để sắp xếp)</div>

              {movableColumns.map((key, index) => {
                const def = getOrderColumnDef(key);
                const isVisible = !hiddenSet.has(key);
                const isDragging = draggingKey === key;
                const showTopIndicator =
                  draggingKey !== null &&
                  !isDragging &&
                  dropIndex === index &&
                  index < draggingFromIndex;
                const showBottomIndicator =
                  draggingKey !== null &&
                  !isDragging &&
                  dropIndex === index + 1 &&
                  index >= draggingFromIndex;

                return (
                  <div
                    key={key}
                    className={`${styles.rowWrapper} ${
                      showTopIndicator ? styles.dropIndicatorTop : ""
                    } ${showBottomIndicator ? styles.dropIndicatorBottom : ""}`}
                  >
                    <div
                      ref={setRowRef(key)}
                      className={`${styles.row} ${!isVisible ? styles.rowHidden : ""} ${
                        isDragging ? styles.rowDragging : ""
                      }`}
                      style={
                        isDragging
                          ? { transform: `translate3d(0, ${dragOffsetY}px, 0) scale(1.01)` }
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        className={styles.dragHandle}
                        aria-label={`Kéo để sắp xếp cột ${def.label}`}
                        disabled={isSaving}
                        onPointerDown={(e) => handlePointerDownHandle(e, key, index)}
                        onPointerMove={handlePointerMoveHandle}
                        onPointerUp={handlePointerEndHandle}
                        onPointerCancel={handlePointerEndHandle}
                      >
                        <GripVertical size={16} aria-hidden="true" />
                      </button>

                      <label className={styles.checkboxLabel}>
                        <input
                          type="checkbox"
                          className={styles.checkbox}
                          checked={isVisible}
                          disabled={isSaving}
                          onChange={() => toggleColumn(key)}
                        />
                        <span className={styles.labelGroup}>
                          <span className={styles.colName}>{def.label}</span>
                          <span className={styles.colGroupTag}>
                            {ORDER_COLUMN_GROUPS[def.group]}
                          </span>
                        </span>
                      </label>

                      <div className={styles.moveActions}>
                        <button
                          type="button"
                          className={styles.moveBtn}
                          aria-label={`Chuyển cột ${def.label} lên trên`}
                          disabled={isSaving || index === 0}
                          onClick={() => moveColumn(index, index - 1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.moveBtn}
                          aria-label={`Chuyển cột ${def.label} xuống dưới`}
                          disabled={isSaving || index === movableColumns.length - 1}
                          onClick={() => moveColumn(index, index + 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {saveError && (
              <div role="alert" className={styles.errorBanner}>
                {saveError}
              </div>
            )}

            <div className={styles.footer}>
              <button
                type="button"
                className={styles.resetBtn}
                disabled={isSaving || isDraftDefault}
                onClick={handleResetToDefault}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Mặc định
              </button>

              <div className={styles.footerRight}>
                <button
                  type="button"
                  className={styles.cancelBtn}
                  disabled={isSaving}
                  onClick={handleCloseAttempt}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className={styles.saveBtn}
                  disabled={isSaving || !isDirty}
                  onClick={onSave}
                >
                  {isSaving ? "Đang lưu…" : "Lưu"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
