"use client";

import styles from "./FloatingActionGroup.module.css";
import { RefreshButton } from "./RefreshButton";
import { ScrollToTopButton } from "./ScrollToTopButton";
import { HelpContextLink } from "./HelpContextLink";

export interface FloatingActionGroupProps {
  helpLinks?: readonly { prefix: string; href: string }[];
  scrollToTopTargetId?: string;
  enableAutoRefreshOnVisible?: boolean;
}

export function FloatingActionGroup({
  helpLinks,
  scrollToTopTargetId = "orders-filter-card",
  enableAutoRefreshOnVisible = false,
}: FloatingActionGroupProps) {
  return (
    <aside className={styles.container} aria-label="Cụm phím tắt tiện ích">
      {/* Thứ tự trong flex-direction: column-reverse:
          1. RefreshButton ở đáy (anchor)
          2. HelpContextLink ở giữa (hiển thị khi trang có hướng dẫn)
          3. ScrollToTopButton ở trên cùng (hiển thị khi cuộn trang) */}
      <RefreshButton enableAutoRefreshOnVisible={enableAutoRefreshOnVisible} />
      {helpLinks && <HelpContextLink links={helpLinks} />}
      <ScrollToTopButton targetId={scrollToTopTargetId} />
    </aside>
  );
}
