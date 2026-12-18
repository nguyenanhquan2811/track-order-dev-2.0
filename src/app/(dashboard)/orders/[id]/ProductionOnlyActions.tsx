"use client";

import { useEffect, useState, type FormEvent } from "react";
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
}: {
  orderId: number;
  orderCode: string;
  orderVersion: number;
  detail: SafeProductionDetail;
  supplierCatalog?: SupplierCatalog;
  detailHref: string;
  returnHref: string;
  onlyAction?: import("../production/ProductionPanel").ProductionOnlyAction;
}) {
  const router = useRouter();

  const [dirty, setDirty] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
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

  const requestExit = () => {
    if (dirty) {
      setConfirmExit(true);
      return;
    }
    router.push(returnHref);
  };

  const discardAndExit = () => {
    setConfirmExit(false);
    markClean();
    router.push(returnHref);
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
    router.push(`${target.pathname}?${params.toString()}`, { scroll: false });
  };

  return (
    <section className={styles.card} aria-labelledby="production-actions-title" onSubmitCapture={preserveDraftOnSupplierSearch}>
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
            router.replace(returnHref);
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
          confirmText="Bỏ nháp và về chi tiết"
          cancelText="Tiếp tục sửa"
          onCancel={() => setConfirmExit(false)}
          onConfirm={discardAndExit}
        />
      )}
    </section>
  );
}
