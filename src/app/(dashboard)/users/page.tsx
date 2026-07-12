import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import { getUsers, getAllRolesForSelect } from "@/modules/users/queries";
import { formatDateTime } from "@/shared/utils/data";
import styles from "./page.module.css";
import { Search } from "lucide-react";
import Link from "next/link";
// import {
//     AssignRoleSelect,
//     CreateUserButton,
//     EditUserDetails,
// } from "./UserActionsClient";

// trang quản lý người dùng của admin
export default async function UsersPage({
    searchParams,
}: {
    searchParams: Promise<{ search?: string }>;
}) {
    // b1: lấy session
    const session = await auth();
    // b2: kiểm tra quyền: nếu không có quyền thì ném error, error sẽ được bắt bởi error.tsx
    requirePermission(session, PERMISSIONS.USER.VIEW_LIST);

    const params = await searchParams;
    const search = params.search || "";

    const users = await getUsers(search);
    const roles = await getAllRolesForSelect();

    const canUpdate = hasPermission(session?.user?.permissions, PERMISSIONS.USER.UPDATE);
    const canDelete = hasPermission(session?.user?.permissions, PERMISSIONS.USER.DELETE);
    const canReset = hasPermission(session?.user?.permissions, PERMISSIONS.USER.RESET_PASSWORD);

    return (
        <section className={styles.container}>
            {/* HEADER */}
            <div className={styles.header}>
                <div className={styles.titleBlock}>
                    <h1 className={styles.title}>Quản lý Người dùng</h1>
                    <p className={styles.description}>Danh sách tài khoản và phân quyền truy cập hệ thống.</p>
                </div>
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
                        <Link href="/users" className={styles.resetLink}>
                            Xóa bộ lọc
                        </Link>
                    )}
                </form>

                {canUpdate && (
                    <div style={{ marginLeft: "auto" }}>
                        {/* <CreateUserButton roles={roles} /> */}
                    </div>
                )}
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
                                    {/* <th>Trạng thái</th> */}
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
                                        {/* <td>
                                            {canUpdate ? (
                                                // <AssignRoleSelect user ={user} roles={roles} />
                                            ) : user.role ? (
                                                <span className={`${styles.badge} ${styles.badgeRole}`}>
                                                    {user.role.name}
                                                </span>
                                            ) : (
                                                <span className={styles.badgeNoRole}>—</span>
                                            )}
                                        </td> */}
                                        {/* NGÀY TẠO */}
                                        <td>{formatDateTime(user.createdAt)}</td>
                                        {/* THAO TÁC */}
                                        <td>
                                            <div className={styles.actionGroup}>
                                                {/* <EditUserDetails
                                                    user={user}
                                                    role={roles}
                                                    canUpdate={canUpdate}
                                                    canReset={canReset}
                                                    canDelete={canDelete}
                                                /> */}
                                            </div>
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
