"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreditCard, Link2, ListChecks, Plus, PlusCircle } from "lucide-react";
import styles from "./FloatingActionGroup.module.css";
import { RefreshButton } from "./RefreshButton";
import { ScrollToTopButton } from "./ScrollToTopButton";
import { HelpContextLink } from "./HelpContextLink";
import { Portal } from "./Portal";

export type QuickNavKey = "my-work" | "create-order" | "tracking-link" | "payment-review";

export interface QuickNavAction {
  key: QuickNavKey;
  label: string;
  href: string;
}

export interface FloatingActionGroupProps {
  helpLinks?: readonly { prefix: string; href: string }[];
  quickLinks?: readonly QuickNavAction[];
  scrollToTopTargetId?: string;
  enableAutoRefreshOnVisible?: boolean;
}

interface BubblePosition {
  left: number;
  top: number;
}

interface Offset {
  x: number;
  y: number;
}

const STORAGE_KEY = "floating-action-group-position";
const DRAG_THRESHOLD_PX = 6;
const VIEWPORT_MARGIN_PX = 10;
const BUBBLE_GAP_PX = 8;
const LONG_PRESS_MS = 400;

const QUICK_NAV_ICONS: Record<QuickNavKey, typeof ListChecks> = {
  "my-work": ListChecks,
  "create-order": PlusCircle,
  "tracking-link": Link2,
  "payment-review": CreditCard,
};

function clampPosition(left: number, top: number, size: number): BubblePosition {
  const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - size - VIEWPORT_MARGIN_PX);
  const maxTop = Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - size - VIEWPORT_MARGIN_PX);
  return {
    left: Math.min(Math.max(VIEWPORT_MARGIN_PX, left), maxLeft),
    top: Math.min(Math.max(VIEWPORT_MARGIN_PX, top), maxTop),
  };
}

function snapToHorizontalEdge(left: number, top: number, size: number): BubblePosition {
  const clamped = clampPosition(left, top, size);
  const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - size - VIEWPORT_MARGIN_PX);
  const centerX = clamped.left + size / 2;
  return {
    left: centerX < window.innerWidth / 2 ? VIEWPORT_MARGIN_PX : maxLeft,
    top: clamped.top,
  };
}

/**
 * Sắp xếp đối xứng với bán kính nhỏ nhất có thể quanh bong bóng chính:
 * - Chia không gian thành 4 góc phần tư theo dấu `+` (mở 360° ở giữa, 180° ở cạnh, 90° ở góc).
 * - Tính chính xác bán kính tối thiểu r = max(r_tâm, minPairDist / (2 * sin(Δθ / 2)))
 *   để các bong bóng vừa ôm sát nút trung tâm nhất vừa cách đều nhau ≥ BUBBLE_GAP_PX (8px).
 * - Nếu 1 lớp quá chật (như ở góc 90°), tự tách thành 2 lớp đồng tâm đối xứng qua đường chéo.
 */
function computeRadialOffsets(
  count: number,
  cx: number,
  cy: number,
  vw: number,
  vh: number,
  childSize: number,
  toggleSize: number,
): Offset[] {
  if (count === 0) return [];
  const halfChild = childSize / 2;
  const minCenterDist = (toggleSize + childSize) / 2 + BUBBLE_GAP_PX;
  const minPairDist = childSize + BUBBLE_GAP_PX;
  const edgeNeed = minCenterDist + halfChild + VIEWPORT_MARGIN_PX;

  const minX = VIEWPORT_MARGIN_PX + halfChild - cx;
  const maxX = vw - VIEWPORT_MARGIN_PX - halfChild - cx;
  const minY = VIEWPORT_MARGIN_PX + halfChild - cy;
  const maxY = vh - VIEWPORT_MARGIN_PX - halfChild - cy;

  const hasRight = vw - cx >= edgeNeed;
  const hasLeft = cx >= edgeNeed;
  const hasTop = cy >= edgeNeed;
  const hasBottom = vh - cy >= edgeNeed;

  // Xác định cung góc đối xứng dựa trên các phía còn thoáng
  let arcStart: number;
  let arcSpan: number;
  if (hasLeft && hasRight && hasTop && hasBottom) {
    // Giữa màn hình: vòng tròn đầy đủ 360°
    arcStart = -Math.PI / 2;
    arcSpan = 2 * Math.PI;
  } else if (hasLeft && hasRight && hasTop) {
    // Sát đáy: cung 180° đối xứng lên trên
    arcStart = Math.PI;
    arcSpan = Math.PI;
  } else if (hasLeft && hasRight && hasBottom) {
    // Sát đỉnh: cung 180° đối xứng xuống dưới
    arcStart = 0;
    arcSpan = Math.PI;
  } else if (hasTop && hasBottom && hasLeft) {
    // Sát mép phải: cung 180° đối xứng sang trái
    arcStart = Math.PI / 2;
    arcSpan = Math.PI;
  } else if (hasTop && hasBottom && hasRight) {
    // Sát mép trái: cung 180° đối xứng sang phải
    arcStart = -Math.PI / 2;
    arcSpan = Math.PI;
  } else {
    // Sát 1 góc: cung 90° đối xứng qua đường chéo 45° của góc đó
    const goRight = vw - cx >= cx;
    const goDown = vh - cy >= cy;
    if (goRight && goDown) arcStart = 0;
    else if (!goRight && goDown) arcStart = Math.PI / 2;
    else if (!goRight && !goDown) arcStart = Math.PI;
    else arcStart = (3 * Math.PI) / 2;
    arcSpan = Math.PI / 2;
  }

  const isFullCircle = arcSpan >= 2 * Math.PI - 0.01;
  const isCorner = arcSpan <= Math.PI / 2 + 0.01;

  // Bán kính tối thiểu để n nút trên cung span cách nhau ≥ minPairDist
  const minRadiusForRing = (n: number, minR: number) => {
    if (n <= 1) return minR;
    const step = isFullCircle ? arcSpan / n : arcSpan / (n - 1);
    const needed = step >= Math.PI ? minR : minPairDist / (2 * Math.sin(step / 2));
    return Math.max(minR, needed);
  };

  // Góc màn hình cho phép 2 lớp (inner/outer) ôm sát tâm & đối xứng hơn khi có ≥ 4 nút
  const placeRing = (n: number, r: number, phaseShift = 0): Offset[] => {
    const out: Offset[] = [];
    for (let i = 0; i < n; i++) {
      let angle: number;
      if (isFullCircle) {
        angle = arcStart + (i * arcSpan) / n + phaseShift;
      } else if (n === 1) {
        angle = arcStart + arcSpan / 2;
      } else {
        angle = arcStart + (i * arcSpan) / (n - 1);
      }
      const x = Math.min(Math.max(minX, Math.cos(angle) * r), maxX);
      const y = Math.min(Math.max(minY, Math.sin(angle) * r), maxY);
      out.push({ x: Math.round(x), y: Math.round(y) });
    }
    return out;
  };

  const singleR = minRadiusForRing(count, minCenterDist);
  if (!isCorner || count <= 3 || singleR <= minCenterDist + childSize * 0.75) {
    return placeRing(count, singleR);
  }

  // Tách 2 lớp đồng tâm đối xứng trong góc 90°:
  // tìm số nút lớp trong lớn nhất vẫn nằm gọn sát tâm (r1 ≤ minCenterDist + 24px)
  const innerMax = Math.max(2, Math.floor(count / 2));
  let innerCount = 2;
  for (let k = innerMax; k >= 2; k--) {
    if (minRadiusForRing(k, minCenterDist) <= minCenterDist + 26) {
      innerCount = k;
      break;
    }
  }
  const outerCount = count - innerCount;
  const r1 = minRadiusForRing(innerCount, minCenterDist);
  const r2 = minRadiusForRing(outerCount, r1 + childSize + BUBBLE_GAP_PX);

  return [...placeRing(innerCount, r1), ...placeRing(outerCount, r2)];
}

function ActionTooltip({
  label,
  offset,
  delayMs,
  tipOnRight,
  children,
}: {
  label: string;
  offset: Offset;
  delayMs: number;
  tipOnRight: boolean;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const timerRef = useRef<number | null>(null);
  const longPressedAtRef = useRef(0);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearTimer(), []);

  const handlePointerDown = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      longPressedAtRef.current = Date.now();
      setShown(true);
    }, LONG_PRESS_MS);
  };

  const hide = () => {
    clearTimer();
    setShown(false);
  };

  const handleClickCapture = (event: React.MouseEvent<HTMLSpanElement>) => {
    if (shown || Date.now() - longPressedAtRef.current < 300) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return (
    <span
      className={`${styles.orbitItem} ${tipOnRight ? styles.tipRight : ""} ${shown ? styles.tipShown : ""}`}
      style={{ "--dx": `${offset.x}px`, "--dy": `${offset.y}px`, "--delay": `${delayMs}ms` } as React.CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerUp={hide}
      onPointerCancel={hide}
      onPointerLeave={hide}
      onContextMenu={(event) => event.preventDefault()}
      onClickCapture={handleClickCapture}
    >
      {children}
      <span className={styles.tooltip} role="tooltip">
        {label}
      </span>
    </span>
  );
}

export function FloatingActionGroup({
  helpLinks,
  quickLinks = [],
  scrollToTopTargetId = "orders-filter-card",
  enableAutoRefreshOnVisible = false,
}: FloatingActionGroupProps) {
  const [open, setOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [position, setPosition] = useState<BubblePosition | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [lastPathname, setLastPathname] = useState<string | null>(null);
  const containerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    size: number;
    moved: boolean;
  } | null>(null);
  const lastDragEndAtRef = useRef(0);
  const pathname = usePathname();
  const panelId = useId();

  // Đóng menu khi điều hướng sang trang khác
  if (lastPathname !== null && lastPathname !== pathname) {
    setLastPathname(pathname);
    if (open) setOpen(false);
  } else if (lastPathname === null) {
    setLastPathname(pathname);
  }

  const getToggleSize = useCallback(() => {
    const rect = toggleRef.current?.getBoundingClientRect();
    return rect ? Math.max(rect.width, rect.height) : 46;
  }, []);

  // Khôi phục vị trí đã lưu và lấy kích thước viewport sau khi mount
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<BubblePosition>;
        if (typeof parsed.left === "number" && typeof parsed.top === "number" && Number.isFinite(parsed.left) && Number.isFinite(parsed.top)) {
          setPosition(snapToHorizontalEdge(parsed.left, parsed.top, getToggleSize()));
        }
      } catch {
        // Bỏ qua nếu localStorage bị chặn hoặc dữ liệu lỗi
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [getToggleSize]);

  // Giữ bong bóng trong màn hình khi đổi kích thước hoặc xoay thiết bị
  useEffect(() => {
    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      setPosition((current) => (current ? snapToHorizontalEdge(current.left, current.top, getToggleSize()) : null));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [getToggleSize]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleTogglePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const toggle = toggleRef.current;
    if (!toggle) return;

    const rect = toggle.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      size: Math.max(rect.width, rect.height),
      moved: false,
    };
    toggle.setPointerCapture(event.pointerId);
  };

  const handleTogglePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setIsDragging(true);
    }
    if (!drag.moved) return;

    setPosition(clampPosition(drag.originLeft + dx, drag.originTop + dy, drag.size));
  };

  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setIsDragging(false);

    if (drag.moved && !cancelled) {
      lastDragEndAtRef.current = Date.now();
      const next = snapToHorizontalEdge(
        drag.originLeft + (event.clientX - drag.startX),
        drag.originTop + (event.clientY - drag.startY),
        drag.size,
      );
      setPosition(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Bỏ qua nếu không lưu được localStorage
      }
    }
  };

  const handleToggleClick = () => {
    if (Date.now() - lastDragEndAtRef.current < 250) return;
    setOpen((prev) => !prev);
  };

  const visibleQuickLinks = quickLinks.filter((link) => link.href !== pathname);
  const hasHelpLink = Boolean(
    helpLinks?.some(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`)),
  );

  // Danh sách các nút con sẽ xoay quanh bong bóng chính
  const orbitItems: { key: string; label: string; node: ReactNode }[] = [
    {
      key: "refresh",
      label: "Làm mới trang",
      node: <RefreshButton enableAutoRefreshOnVisible={enableAutoRefreshOnVisible} />,
    },
    ...(helpLinks && hasHelpLink
      ? [{
          key: "help",
          label: "Hướng dẫn màn hình này",
          node: <HelpContextLink links={helpLinks} />,
        }]
      : []),
    ...visibleQuickLinks.map((item) => {
      const Icon = QUICK_NAV_ICONS[item.key];
      return {
        key: item.key,
        label: item.label,
        node: (
          <Link
            href={item.href}
            prefetch={false}
            className={styles.quickIcon}
            aria-label={item.label}
            title={item.label}
            onClick={() => setOpen(false)}
          >
            <Icon size={18} aria-hidden="true" />
          </Link>
        ),
      };
    }),
    {
      key: "scroll-top",
      label: "Quay lại đầu trang",
      node: <ScrollToTopButton targetId={scrollToTopTargetId} />,
    },
  ];

  const isMobile = viewport.width > 0 && viewport.width <= 768;
  const toggleSize = isMobile ? 44 : 46;
  const childSize = isMobile ? 40 : 42;
  const edgeOffset = isMobile ? 14 : 20;
  const cx = position
    ? position.left + toggleSize / 2
    : viewport.width > 0 ? viewport.width - edgeOffset - toggleSize / 2 : 0;
  const cy = position
    ? position.top + toggleSize / 2
    : viewport.height > 0 ? viewport.height - edgeOffset - toggleSize / 2 : 0;

  const offsets = viewport.width > 0 && viewport.height > 0
    ? computeRadialOffsets(orbitItems.length, cx, cy, viewport.width, viewport.height, childSize, toggleSize)
    : orbitItems.map(() => ({ x: 0, y: 0 }));

  const containerClassName = [
    styles.container,
    open ? styles.open : "",
    isDragging ? styles.dragging : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Portal>
      <aside
        ref={containerRef}
        className={containerClassName}
        data-floating-action-group=""
        style={position ? { left: position.left, top: position.top, right: "auto", bottom: "auto" } : undefined}
        aria-label="Cụm phím tắt tiện ích"
      >
        <button
          ref={toggleRef}
          type="button"
          className={styles.toggle}
          onPointerDown={handleTogglePointerDown}
          onPointerMove={handleTogglePointerMove}
          onPointerUp={(event) => finishDrag(event, false)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onClick={handleToggleClick}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? "Đóng tiện ích nhanh" : "Mở tiện ích nhanh"}
          title={open ? "Đóng tiện ích nhanh" : "Tiện ích nhanh (kéo để di chuyển)"}
        >
          <Plus size={22} aria-hidden="true" />
        </button>

        <div id={panelId} className={styles.orbit} aria-hidden={!open}>
          {orbitItems.map((item, index) => {
            const offset = offsets[index] ?? { x: 0, y: 0 };
            const tipOnRight = viewport.width > 0 && cx + offset.x < viewport.width / 2;
            return (
              <ActionTooltip key={item.key} label={item.label} offset={offset} delayMs={index * 45} tipOnRight={tipOnRight}>
                {item.node}
              </ActionTooltip>
            );
          })}
        </div>
      </aside>
    </Portal>
  );
}
