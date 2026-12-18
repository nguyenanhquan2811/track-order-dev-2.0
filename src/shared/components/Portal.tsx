"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const subscribeToClient = () => () => undefined;
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

interface PortalProps {
    children: ReactNode;
}

// lấy document body để render children ra ngoài modal
export function Portal({ children }: PortalProps) {
    // check xem có đang ở client không
    // nếu không có cái này thì React báo lỗi TypeError: Cannot read properties of null (reading 'children')
    const mounted = useSyncExternalStore(
        subscribeToClient,
        getClientSnapshot,
        getServerSnapshot,
    );

    // nếu không ở client thì return null
    if (!mounted || typeof document === "undefined") {
        return null;
    }

    // render children ra ngoài modal để không bị che bởi các modal khác
    return createPortal(children, document.body);
}
