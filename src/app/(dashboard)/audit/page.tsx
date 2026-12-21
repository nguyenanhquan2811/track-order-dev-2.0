import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { AUDIT_LOG_PAGE_SIZE, getAuditLogsPage } from "@/modules/audit/queries";
import styles from "./page.module.css";
import Link from "next/link";
import { Search, History } from "lucide-react";
import { AuditTable } from "./AuditTable";

export default async function AuditLogPage({
    searchParams,
}: {
    searchParams: Promise<{ search?: string }>;
}) {
    await requireBusinessActionV1(BUSINESS_ACTIONS.AUDIT.ORDER_HISTORY_VIEW, undefined);

    const params = await searchParams;
    const search = params.search?.trim() || undefined;
    const returnToUrl = encodeURIComponent(search ? `/audit?search=${encodeURIComponent(search)}` : "/audit");
    const { logs, hasMore, nextCursor } = await getAuditLogsPage({
        search,
        take: AUDIT_LOG_PAGE_SIZE,
    });
    const serializedLogs = logs.map((log) => ({
        ...log,
        createdAt: log.createdAt.toISOString(),
    }));

    return (
        <section className={styles.container}>
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <History size={24} className={styles.titleIcon} />
                        Lịch sử thay đổi đơn hàng
                    </h1>
                    <p className={styles.description}>
                        Toàn bộ lịch sử thao tác: ai tạo, ai cập nhật, chuyển trạng thái nào, lúc nào.
                    </p>
                </div>
            </div>

            {/* Thanh tìm kiếm */}
            <div className={styles.toolbar}>
                <form method="GET" action="/audit" className={styles.searchForm}>
                    <div className={styles.searchWrapper}>
                        <Search size={16} className={styles.searchIcon} />
                        <input
                            type="text"
                            name="search"
                            defaultValue={params.search || ""}
                            placeholder="Lọc theo mã đơn hoặc tên khách hàng, VD: BH86868... Lê Chi..."
                            className={styles.searchInput}
                            autoFocus
                        />
                    </div>
                    <button type="submit" className={styles.searchBtn}>Tìm kiếm</button>
                    {search && (
                        <Link href="/audit" className={styles.resetLink} prefetch={false}>
                            Xóa bộ lọc
                        </Link>
                    )}
                </form>

                {search && (
                    <span className={styles.filterBadge}>
                        🔍 Đang lọc: {search}
                    </span>
                )}
            </div>

            <AuditTable
                key={search ?? ""}
                initialLogs={serializedLogs}
                initialHasMore={hasMore}
                initialNextCursor={nextCursor}
                search={search}
                returnToUrl={returnToUrl}
            />
        </section>
    );
}
