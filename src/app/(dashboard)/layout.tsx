// layout dashboard
import { auth } from "@/infrastructure/auth";
import { Navbar } from "@/shared/components/Narbar";
import styles from "./layout.module.css";
import { SpeedInsights } from "@vercel/speed-insights/next"
import { ActiveStatusChecker } from "@/shared/components/ActiveStatusChecker";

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
      <div className={styles.sideBarWrapper}> {/*div này để dữ layout ảo cho dashboard nổi*/}
        <Navbar session={session} />
      </div>

      {/* main content */}
      <div className={styles.main}>
        {/* content of page */}
        <div className={styles.content}>
          {children}
          {/*  */}

        </div>
      </div>
      {/* speed insights vercel */}
      <SpeedInsights sampleRate={0.1} />
      {session && <ActiveStatusChecker />}
    </div>
  );
}
