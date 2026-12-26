// layout dashboard
import { getServerSession } from "@/infrastructure/getServerSession";
import { Navbar } from "@/shared/components/Navbar";
import styles from "./layout.module.css";
import { SpeedInsights } from "@vercel/speed-insights/next"
import { RealtimeBrokerProvider } from '@/modules/realtime/context/RealtimeContext';
// import NotificationBell from '@/shared/components/notification/NotificationBell';
import RealtimeToast from '@/shared/components/notification/RealtimeToast';
import { NotificationProvider } from "@/shared/context/NotificationContext";
import { getNotificationPage } from "@/modules/notifications/queries";
import { getCurrentActor } from "@/modules/authz";
import type { RoleSlug } from "@/types/auth";
import { PushNotificationBridge } from "@/shared/components/notification/PushNotificationBridge";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS as A } from "@/lib/authorization/business-actions";
import { getHelpContextLinks } from "@/modules/help/queries";
import { getPendingComplaintCount } from "@/modules/complaints/queries";
import { FloatingActionGroup, type QuickNavAction } from "@/shared/components/FloatingActionGroup";
import { Suspense } from "react";
import { DirtyFormsProvider } from "@/shared/context/DirtyFormsContext";
import { ReturnScrollManager } from "@/shared/components/navigation/ReturnScrollManager";

export const maxDuration = 60;

// layout dashboard, được dùng cho các route con trong src/app/(dashboard)/...
export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [authSession, actor] = await Promise.all([getServerSession(), getCurrentActor()]);
  const session = authSession && actor.isActive && actor.roleId !== null && actor.roleSlug !== null
    ? {
      ...authSession,
      user: {
        ...authSession.user,
        id: actor.id,
        name: actor.name,
        phone: actor.phone,
        roleId: actor.roleId,
        roleSlug: actor.roleSlug as RoleSlug,
        permissions: actor.permissions,
        active: true,
      },
    }
    : null;
  const initialNotifications = session
    ? await getNotificationPage(actor, { limit: 30 })
    : { data: [], totalUnread: 0, nextCursor: null };
  const pendingComplaintCount = session ? await getPendingComplaintCount(actor) : 0;
  const navDefinitions = [
    ["/help", A.HELP.PAGE_VIEW],
    ["/", A.DASHBOARD.PAGE_VIEW], ["/orders", A.ORDER.LIST_VIEW],
    ["/complaints", A.COMPLAINT.LIST_VIEW],
    ["/orders?taskStatus=action_needed", A.NAVIGATION.ORDER_ACTION_NEEDED_VIEW],
    ["/orders?taskStatus=action_needed&ownByMe=own", A.NAVIGATION.ORDER_INCOMPLETE_OWN_VIEW],
    ["/generateLinkTracking", A.TRACKING.MANAGE_PAGE_VIEW], ["/payments/review", A.PAYMENT.REVIEW_QUEUE_VIEW],
    ["/audit", A.AUDIT.ORDER_HISTORY_VIEW], ["/settings/calendar", A.CALENDAR.MANAGE_PAGE_VIEW],
    ["/settings/storage", A.STORAGE.MANAGE_VIEW], ["/settings/vehicles", A.VEHICLE.CATALOG_MANAGE_PAGE_VIEW],
    ["/settings/payments", A.PAYMENT.SETTINGS_VIEW], ["/settings/notifications", A.NOTIFICATION.PREFERENCES_VIEW],
    ["/settings/notifications/manage", A.NOTIFICATION.RULES_MANAGE], ["/users", A.USER.LIST_VIEW], ["/roles", A.ROLE.LIST_VIEW],
  ] as const;
  const actionNeededAllowed = authorizeBusinessAction(actor, A.NAVIGATION.ORDER_ACTION_NEEDED_VIEW, undefined).allowed;
  const productionNavAllowed = authorizeBusinessAction(actor, A.PRODUCTION.VIEW_QUEUE, { kind: "queue" }).allowed;
  const productionDashboardAllowed = authorizeBusinessAction(actor, A.PRODUCTION.DASHBOARD_VIEW, { kind: "queue" }).allowed;
  const allowedHrefs = actor.isActive ? [...new Set([...navDefinitions
    .filter(([href, action]) => authorizeBusinessAction(actor, action, undefined).allowed && !(href.includes("ownByMe=own") && actionNeededAllowed))
    .map(([href]) => href),
  ...(productionDashboardAllowed ? ["/"] : []),
  ...(productionNavAllowed || authorizeBusinessAction(actor, A.ORDER.LIST_VIEW, undefined).allowed ? ["/"] : [])])] : [];

  const quickLinks: QuickNavAction[] = actor.isActive ? [
    ...((productionNavAllowed || authorizeBusinessAction(actor, A.ORDER.LIST_VIEW, undefined).allowed)
      ? [{ key: "my-work" as const, label: "Công việc của tôi", href: "/" }] : []),
    ...(authorizeBusinessAction(actor, A.ORDER.CREATE_PAGE_VIEW, undefined).allowed
      ? [{ key: "create-order" as const, label: "Tạo đơn mới", href: "/orders/create" }] : []),
    ...(authorizeBusinessAction(actor, A.TRACKING.MANAGE_PAGE_VIEW, undefined).allowed
      ? [{ key: "tracking-link" as const, label: "Tạo link tra cứu", href: "/generateLinkTracking" }] : []),
    ...(authorizeBusinessAction(actor, A.PAYMENT.REVIEW_QUEUE_VIEW, undefined).allowed
      ? [{ key: "payment-review" as const, label: "Duyệt thanh toán", href: "/payments/review" }] : []),
  ] : [];

  return (
    <NotificationProvider
      initialItems={initialNotifications.data}
      initialUnreadCount={initialNotifications.totalUnread}
      initialNextCursor={initialNotifications.nextCursor}
    >
      <DirtyFormsProvider>
        <Suspense fallback={null}>
          <ReturnScrollManager />
        </Suspense>
        {/*  */}
        {session && <PushNotificationBridge />}
        <div className={styles.shell}>
          {/* sidebar navigation menu */}
          <div className={styles.sideBarWrapper}> {/* giữ layout cho dashboard nổi */}
            <Navbar session={session} allowedHrefs={allowedHrefs} pendingComplaintCount={pendingComplaintCount} />
          </div>

          {/* main content */}
          <div className={styles.main}>
            {/* content of page */}
            <div className={styles.content}>
              {/* component real-time để lắng nghe sự kiện order_realtime_update từ server broadcast */}
              {session ? (
                <RealtimeBrokerProvider
                  channelToken={session.user.channelToken}
                  globalChannelToken={session.user.globalChannelToken}
                  realtimeAccessToken={session.user.realtimeAccessToken}
                  realtimeAccessTokenExpiresAt={session.user.realtimeAccessTokenExpiresAt}
                >
                  {children}
                  <RealtimeToast />
                </RealtimeBrokerProvider>
              ) : (
                children
              )}
            </div>
          </div>

          {/* Cụm phím tắt tiện ích nổi (Làm mới trang, Hướng dẫn, Lên đầu trang) */}
          {session && <FloatingActionGroup helpLinks={getHelpContextLinks(actor)} quickLinks={quickLinks} />}

          {/* speed insights vercel */}
          <SpeedInsights sampleRate={0.1} />
        </div>
      </DirtyFormsProvider>
    </NotificationProvider>
  );
}
