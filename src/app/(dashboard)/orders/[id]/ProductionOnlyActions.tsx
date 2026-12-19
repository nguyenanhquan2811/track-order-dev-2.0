"use client";

import { useCallback, useEffect, useState, type FormEvent, type MouseEvent, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { ProductionPanel } from "../production/ProductionPanel";
import type { ProductionDetail } from "@/modules/orders/productionQueries";
import type { SupplierCatalog } from "../production/productionPageData";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import { useDirtyGuard } from "@/shared/hooks/useDirtyGuard";
import { rememberHandoff } from "../production/ProductionFeedback";
import { isTaskReturnHref } from "./orderDetailNavigation";
import styles from "./orderDetailUx.module.css";

type SafeProductionDetail = Omit<ProductionDetail, "history">;

export function ProductionOnlyActions({
  orderId,
  orderCode,
  orderVersion,
  detail,
  supplierCatalog,
  detailHref,
  returnHref,
  onlyAction,
  requestExitRef,
  onExitToDetail,
  onCompleted,
}: {
  orderId: number;
  orderCode: string;
  orderVersion: number;
  detail: SafeProductionDetail;
  supplierCatalog?: SupplierCatalog;
  detailHref: string;
  returnHref: string;
  onlyAction?: import("../production/ProductionPanel").ProductionOnlyAction;
  requestExitRef?: RefObject<(() => void) | null>;
  onExitToDetail?: () => void;
  onCompleted?: () => void;
}) {
  const router = useRouter();

  const [dirty, setDirty] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [pendingSearchHref, setPendingSearchHref] = useState<string | null>(null);
  const { markDirty, markClean } = useDirtyGuard(router.refresh);

  useEffect(() => {
    if (dirty) markDirty();
    else markClean();
  }, [dirty, markClean, markDirty]);

  useEffect(() => {
    // ProductionPanel already owns Back and unload for receipt drafts.
    if (!dirty || detail.stage === "PULLING") return;
    const currentUrl = window.location.href;
    const currentState = window.history.state;
    const question = "Bản nháp sản xuất chưa lưu. Rời trang và bỏ thay đổi?";

    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const onPopState = (event: PopStateEvent) => {
      if (window.location.href === currentUrl || window.confirm(question)) return;
      event.stopImmediatePropagation();
      window.history.pushState(currentState, "", currentUrl);
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("popstate", onPopState, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("popstate", onPopState, true);
    };
  }, [dirty, detail.stage]);

  const navigateExit = useCallback(() => {
    if (onExitToDetail) onExitToDetail();
    else router.push(returnHref);
  }, [onExitToDetail, returnHref, router]);
  const requestExit = useCallback(() => {
    if (dirty) {
      setPendingSearchHref(null);
      setConfirmExit(true);
      return;
    }
    navigateExit();
  }, [dirty, navigateExit]);
  useEffect(() => {
    if (!requestExitRef) return;
    requestExitRef.current = requestExit;
    return () => { requestExitRef.current = null; };
  }, [requestExit, requestExitRef]);

  const discardAndExit = () => {
    setConfirmExit(false);
    markClean();
    if (pendingSearchHref) router.push(pendingSearchHref, { scroll: false });
    else navigateExit();
  };

  const preserveDraftOnSupplierSearch = (event: FormEvent<HTMLElement>) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.method.toLowerCase() !== "get" || !form.elements.namedItem("ncc")) return;
    const target = new URL(form.action, window.location.origin);
    if (target.origin !== window.location.origin || target.pathname !== window.location.pathname) return;

    event.preventDefault();
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === "string") params.append(name, value);
    }
    if (onExitToDetail) { params.set("view", "actions"); params.set("task", "supplier"); }
    const href = `${target.pathname}?${params.toString()}`;
    if (onExitToDetail && dirty) { setPendingSearchHref(href); setConfirmExit(true); }
    else router.push(href, { scroll: false });
  };

  const guardSupplierPage = (event: MouseEvent<HTMLElement>) => {
    if (!onExitToDetail || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element).closest("a");
    if (!anchor) return;
    const target = new URL(anchor.href, window.location.origin);
    if (target.origin !== window.location.origin || target.pathname !== window.location.pathname || (!target.searchParams.has("ncc") && !target.searchParams.has("nccAfter"))) return;
    event.preventDefault(); event.stopPropagation();
    target.searchParams.set("view", "actions"); target.searchParams.set("task", "supplier");
    const href = `${target.pathname}${target.search}${target.hash}`;
    if (dirty) { setPendingSearchHref(href); setConfirmExit(true); }
    else router.push(href, { scroll: false });
  };

  return (
    <section className={styles.card} aria-labelledby="production-actions-title" onSubmitCapture={preserveDraftOnSupplierSearch} onClickCapture={guardSupplierPage}>
      <div className={styles.cardTitle}>
        <h2 id="production-actions-title">Xử lý sản xuất · {orderCode}</h2>
        <button type="button" className={styles.plainBtn} onClick={requestExit}>
          {isTaskReturnHref(returnHref) ? "Công việc của tôi" : returnHref === detailHref ? "Về chi tiết" : "Quay lại công việc"}
        </button>
      </div>
      <div className={styles.cardInner}>
        <ProductionPanel
          requireReadbackOnUnknown
          detail={detail}
          orderId={orderId}
          orderVersion={orderVersion}
          supplierCatalog={supplierCatalog}
          onlyAction={onlyAction}
          onDirtyChange={setDirty}
          onCompleted={(message) => {
            rememberHandoff(orderId, message);
            markClean();
            onCompleted?.();
            router.replace(detailHref);
            router.refresh();
          }}
        />
      </div>
      {confirmExit && (
        <ConfirmDialog
          isOpen
          variant="warning"
          title="Bỏ bản nháp sản xuất?"
          description="Thông tin đang nhập hoặc ảnh chưa xác minh sẽ không được lưu."
          confirmText={pendingSearchHref ? "Bỏ nháp và tìm NCC" : "Bỏ nháp và về chi tiết"}
          cancelText="Tiếp tục sửa"
          onCancel={() => { setConfirmExit(false); setPendingSearchHref(null); }}
          onConfirm={discardAndExit}
        />
      )}
    </section>
  );
}
