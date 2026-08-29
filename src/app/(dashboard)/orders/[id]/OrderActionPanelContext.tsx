"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

interface OrderActionPanelContextValue {
  version: number;
  acceptVersion: (version: number) => void;
  refresh: () => void;
}

const OrderActionPanelContext = createContext<OrderActionPanelContextValue>({
  version: 0,
  acceptVersion: () => undefined,
  refresh: () => undefined,
});

export function OrderActionPanelProvider({
  initialVersion,
  children,
}: {
  initialVersion: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const [version, setVersion] = useState(initialVersion);
  const refresh = useCallback(() => router.refresh(), [router]);
  const acceptVersion = useCallback((nextVersion: number) => {
    setVersion((current) => Math.max(current, nextVersion));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => acceptVersion(initialVersion), 0);
    return () => window.clearTimeout(timer);
  }, [acceptVersion, initialVersion]);

  const value = useMemo(
    () => ({ version, acceptVersion, refresh }),
    [acceptVersion, refresh, version],
  );

  return (
    <OrderActionPanelContext.Provider value={value}>
      {children}
    </OrderActionPanelContext.Provider>
  );
}

export function useOrderActionPanel() {
  return useContext(OrderActionPanelContext);
}
