// layout dashboard
import { auth } from "@/infrastructure/auth";
import { Navbar } from "@/shared/components/Narbar";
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

export const maxDuration = 60;

// layout dashboard, được dùng cho các route con trong src/app/(dashboard)/...
export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [authSession, actor] = await Promise.all([auth(), getCurrentActor()]);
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
    ? await getNotificationPage(actor.id, { limit: 30 }, actor.permissions)
    : { data: [], totalUnread: 0, nextCursor: null };

  return (
    <NotificationProvider
      initialItems={initialNotifications.data}
      initialUnreadCount={initialNotifications.totalUnread}
      initialNextCursor={initialNotifications.nextCursor}
    >
      {/*  */}
      {session && <PushNotificationBridge />}
      <div className={styles.shell}>
        {/* sidebar navigation menu */}
        <div className={styles.sideBarWrapper}> {/* giữ layout cho dashboard nổi */}
          <Navbar session={session} />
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



        {/* speed insights vercel */}
        <SpeedInsights sampleRate={0.1} />
      </div>
    </NotificationProvider>
  );
}
