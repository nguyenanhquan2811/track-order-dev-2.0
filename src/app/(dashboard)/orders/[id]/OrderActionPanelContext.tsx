"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export interface DeliverySnapshot {
  deliveryAddress: string | null;
  vehicleInfo: string | null;
  deliveryPersonId: number | null;
  dispatchNote: string | null;
}

interface OrderActionPanelContextValue {
  version: number;
  acceptVersion: (version: number) => void;
  refresh: () => void;
  deliveryIsDirty: boolean;
  setDeliveryIsDirty: (dirty: boolean) => void;
  deliverySnapshot: DeliverySnapshot;
  acceptDeliverySnapshot: (snapshot: DeliverySnapshot, version: number) => void;
}

const OrderActionPanelContext = createContext<OrderActionPanelContextValue>({
  version: 0,
  acceptVersion: () => undefined,
  refresh: () => undefined,
  deliveryIsDirty: false,
  setDeliveryIsDirty: () => undefined,
  deliverySnapshot: {
    deliveryAddress: null,
    vehicleInfo: null,
    deliveryPersonId: null,
    dispatchNote: null,
  },
  acceptDeliverySnapshot: () => undefined,
});

export function OrderActionPanelProvider({
  initialVersion,
  initialDeliverySnapshot,
  children,
}: {
  initialVersion: number;
  initialDeliverySnapshot: DeliverySnapshot;
  children: ReactNode;
}) {
  const router = useRouter();
  const [version, setVersion] = useState(initialVersion);
  const [deliveryIsDirty, setDeliveryIsDirty] = useState(false);
  const [savedDeliverySnapshot, setSavedDeliverySnapshot] = useState<{
    version: number;
    snapshot: DeliverySnapshot;
  } | null>(null);
  const refresh = useCallback(() => router.refresh(), [router]);
  const acceptVersion = useCallback((nextVersion: number) => {
    setVersion((current) => Math.max(current, nextVersion));
  }, []);
  const acceptDeliverySnapshot = useCallback((snapshot: DeliverySnapshot, nextVersion: number) => {
    setSavedDeliverySnapshot({ version: nextVersion, snapshot });
  }, []);
  const deliverySnapshot = useMemo(
    () => savedDeliverySnapshot && savedDeliverySnapshot.version > initialVersion
      ? savedDeliverySnapshot.snapshot
      : initialDeliverySnapshot,
    [initialDeliverySnapshot, initialVersion, savedDeliverySnapshot],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => acceptVersion(initialVersion), 0);
    return () => window.clearTimeout(timer);
  }, [acceptVersion, initialVersion]);

  const value = useMemo(
    () => ({
      version,
      acceptVersion,
      refresh,
      deliveryIsDirty,
      setDeliveryIsDirty,
      deliverySnapshot,
      acceptDeliverySnapshot,
    }),
    [
      acceptDeliverySnapshot,
      acceptVersion,
      deliveryIsDirty,
      deliverySnapshot,
      refresh,
      version,
    ],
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
