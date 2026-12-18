import { useEffect } from "react";

// Task switching is guarded by OrderActionsWorkspace; protect exits outside that workspace too.
export function useReceiptDraftGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const question = "Ảnh chưa được xác minh xong. Rời trang và bỏ nháp trên thiết bị này?";
    function unload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function click(event: MouseEvent) {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      if (link.origin !== location.origin || (link.pathname === location.pathname && link.search === location.search)) return;
      if (!window.confirm(question)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    // Capture before the app router handles a same-document Back. Never replay
    // the target entry's Next state under the current form URL.
    const formUrl = location.href;
    const formState = history.state;
    function back(event: PopStateEvent) {
      if (location.href === formUrl || window.confirm(question)) return;
      event.stopImmediatePropagation();
      history.pushState(formState, "", formUrl);
    }
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", back, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
      window.removeEventListener("popstate", back, true);
    };
  }, [active]);
}
