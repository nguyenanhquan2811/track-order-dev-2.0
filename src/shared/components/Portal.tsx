"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const subscribeToClient = () => () => undefined;
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

interface PortalProps {
    children: ReactNode;
}

export function Portal({ children }: PortalProps) {
    const mounted = useSyncExternalStore(
        subscribeToClient,
        getClientSnapshot,
        getServerSnapshot,
    );

    if (!mounted || typeof document === "undefined") {
        return null;
    }

    return createPortal(children, document.body);
}
