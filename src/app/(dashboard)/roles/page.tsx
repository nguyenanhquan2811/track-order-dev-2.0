import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import { hasPermission } from "@/permissions/guards";
import { getRoles, getAllPermissions, groupPermissions } from "@/modules/roles/queries";
import styles from "./page.module.css";
import { CreateRoleButton } from "./CreateRoleModal";
import { EditRoleButton, DeleteRoleButton } from "./RoleEditModal";

// trang quản lý vai trò
export default async function RolesPage() {
    // 1. lấy session
    const session = await auth();
    // 2. kiểm tra quyền: nếu không có quyền thì ném error, error sẽ được bắt bởi error.tsx
    requirePermission(session, PERMISSIONS.ROLE.VIEW_LIST);

    // 3. lấy dữ liệu
    const roles = await getRoles();
    const permissions = await getAllPermissions();
    const groupedPermissions = groupPermissions(permissions);

    // 4. kiểm tra quyền để hiển thị button
    const canCreate = hasPermission(session?.user?.permissions, PERMISSIONS.ROLE.CREATE);
    const canUpdate = hasPermission(session?.user?.permissions, PERMISSIONS.ROLE.UPDATE);
    const canDelete = hasPermission(session?.user?.permissions, PERMISSIONS.ROLE.DELETE);

    // 5. return UI
    return (
        <section className={styles.container}>
            <div className={styles.header}>
                <div className={styles.titleBlock}>
                    <h1 className={styles.title}>Quản lý Vai trò</h1>
                    <p className={styles.description}>Định nghĩa các vai trò và thiết lập nhóm quyền tương ứng.</p>
                </div>
                {canCreate && (
                    <div>
                        <CreateRoleButton groupedPermissions={groupedPermissions} />
                    </div>
                )}
            </div>

            {roles.length === 0 ? (
                <div className={styles.emptyState}>
                    <h3 className={styles.emptyTitle}>Chưa có vai trò nào</h3>
                    <p>Hãy tạo vai trò đầu tiên để bắt đầu phân quyền.</p>
                </div>
            ) : (
                <div className={styles.grid}>
                    {roles.map(role => {
                        // Group permissions của role này để hiển thị
                        const rolePerms = role.rolePermissions.map(rp => rp.permission);
                        const roleGroupedPerms = groupPermissions(rolePerms);

                        return (
                            // mỗi role là một card, card này chứa thông tin của role đó
                            <div key={role.id} className={styles.card}>
                                <div className={styles.cardHeader}>
                                    <div className={styles.cardTitleGroup}>
                                        <h3 className={styles.cardTitle}>{role.name}</h3>
                                        <span className={styles.cardSlug}>{role.slug}</span>
                                    </div>
                                    <div className={styles.cardMeta}>
                                        <span className={styles.userCount} title={`${role._count.users} người dùng đang có vai trò này`}>
                                            👥 {role._count.users}
                                        </span>
                                    </div>
                                </div>

                                {role.description && (
                                    <p className={styles.cardDesc}>{role.description}</p>
                                )}

                                {/* hiển thị danh sách quyền đã gán */}
                                <div className={styles.permSection}>
                                    <h4 className={styles.permSectionTitle}>Quyền hạn đã gán</h4>

                                    {/* hiển thị danh sách quyền */}
                                    {rolePerms.length === 0 ? (
                                        <div className={styles.noPerms}>Chưa gán quyền nào.</div>
                                    ) : (
                                        <div className={styles.permGroups}>
                                            {/* mỗi quyền được hiển thị dưới dạng một badge */}
                                            {Object.entries(roleGroupedPerms).map(([group, perms]) => (
                                                <div key={group} className={styles.permGroup}>
                                                    <span className={styles.permGroupLabel}>{group}</span>

                                                    <div className={styles.permBadges}>
                                                        {perms.map(p => (
                                                            <span key={p.id} className={styles.permBadge} title={p.description || p.code}>
                                                                {p.description}
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className={styles.cardFooter}>
                                    {canUpdate && (role.slug !== 'admin') && (
                                        <EditRoleButton
                                            role={role}
                                            groupedPermissions={groupedPermissions}
                                        />
                                    )}
                                    {canDelete && (role.slug !== 'admin') && (
                                        <DeleteRoleButton role={role} />
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
