import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import { getUsers, getAllRolesForSelect } from "@/modules/users/queries";
import { formatDateTime } from "@/shared/utils/dateTime";
import styles from "./page.module.css";
import { Search, Users } from "lucide-react";
import Link from "next/link";
import {
    EditUserDetails,
    CreateUserButton,
} from "./UserActionsClient";

// trang quản lý người dùng của admin
export default async function UsersPage({
    searchParams,
}: {
    searchParams: Promise<{ search?: string }>;
}) {
    const actor = await requirePermissionV2(PERMISSIONS.USER.VIEW_LIST);

    const params = await searchParams;
    const search = params.search || "";

    const users = await getUsers(search);
    const roles = await getAllRolesForSelect();

    const canUpdate = hasPermission(actor.permissions, PERMISSIONS.USER.UPDATE);
    // const canDelete = hasPermission(session?.user?.permissions, PERMISSIONS.USER.DELETE);
    // const canReset = hasPermission(session?.user?.permissions, PERMISSIONS.USER.RESET_PASSWORD);

    return (
        <section className={styles.container}>
            {/* HEADER */}
            <div className={styles.headerCard}>
                <div className={styles.headerTitleGroup}>
                    <h1 className={styles.title}>
                        <Users size={24} className={styles.titleIcon} />
                        Quản lý Người dùng
                    </h1>
                    <p className={styles.description}>Danh sách tài khoản và phân quyền truy cập hệ thống.</p>
                </div>

                {canUpdate && (
                    <CreateUserButton roles={roles} />
                )}
            </div>

            {/* TOOLBAR  */}
            <div className={styles.toolbar}>
                <form method="GET" action="/users" className={styles.searchForm}>
                    <div className={styles.searchWrapper}>
                        <Search size={16} className={styles.searchIcon} />
                        <input
                            type="text"
                            name="search"
                            defaultValue={search}
                            placeholder="Tìm tên, số điện thoại..."
                            className={styles.searchInput}
                        />
                    </div>
                    <button type="submit" className={styles.searchBtn}>Tìm kiếm</button>
                    {search && (
                        <Link href="/users" className={styles.resetLink} prefetch={false}>
                            Xóa bộ lọc
                        </Link>
                    )}
                </form>
            </div>

            {/* TABLE */}
            <div className={styles.tableCard}>
                <div className={styles.statsBar}>
                    Hiển thị {users.length} người dùng
                </div>
                {users.length === 0 ? (
                    <div className={styles.emptyState}>
                        <h3 className={styles.emptyTitle}>Không tìm thấy người dùng</h3>
                        <p>Hãy thử tìm kiếm với từ khóa khác.</p>
                    </div>
                ) : (
                    <div className={styles.tableScroll}>
                        <table className={styles.table}>
                            <thead>
                                <tr>
                                    <th>Thông tin</th>
                                    <th>Trạng thái</th>
                                    <th>Vai trò (Role)</th>
                                    <th>Ngày tạo</th>
                                    <th>Thao tác</th>
                                </tr>
                            </thead>
                            <tbody>
                                {users.map(user => (
                                    <tr key={user.id}>
                                        {/* THÔNG TIN */}
                                        <td>
                                            <div className={styles.userCell}>
                                                <span className={styles.userName}>{user.name}</span>
                                                <span className={styles.userPhone}>{user.phone_number}</span>
                                            </div>
                                        </td>

                                        {/* TRẠNG THÁI */}
                                        <td>
                                            {user.isActive ? (
                                                <span className={`${styles.badge} ${styles.badgeActive}`}>Hoạt động</span>
                                            ) : (
                                                <span className={`${styles.badge} ${styles.badgeInactive}`}>Bị khóa</span>
                                            )}

                                        </td>

                                        {/* VAI TRÒ  */}
                                        <td>
                                            {user.role ? (
                                                <span className={`${styles.badge} ${styles.badgeRole}`}>
                                                    {user.role.name}
                                                </span>
                                            ) : (
                                                <span className={styles.badgeNoRole}>—</span>
                                            )}
                                        </td>

                                        {/* NGÀY TẠO */}
                                        <td>{formatDateTime(user.createdAt)}</td>

                                        {/* THAO TÁC */}
                                        <td>

                                            <EditUserDetails
                                                actorId={actor.id}
                                                permissions={actor.permissions}
                                                user={user}
                                                roles={roles}
                                            />

                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </section>
    );
}
