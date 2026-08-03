// layout dashboard
import { auth } from "@/infrastructure/auth";
import { Navbar } from "@/shared/components/Narbar";
import styles from "./layout.module.css";
import { SpeedInsights } from "@vercel/speed-insights/next"
import { ActiveStatusChecker } from "@/shared/components/ActiveStatusChecker";
import { RealtimeBrokerProvider } from '@/shared/context/RealtimeContext';
import { PERMISSIONS } from '@/permissions/registry';
// import NotificationBell from '@/shared/components/notification/NotificationBell';
import RealtimeToast from '@/shared/components/notification/RealtimeToast';

// layout dashboard, được dùng cho các route con trong src/app/(dashboard)/...
export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await auth();

  return (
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
              userId={session.user.id}
              permissions={session.user.permissions}
              hasViewPermission={
                session.user.permissions.includes(PERMISSIONS.ORDER.VIEW)
              }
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

      {/* cheker active */}
      {session && <ActiveStatusChecker />}
    </div>
  );
}
