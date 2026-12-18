import Link from "next/link";
import { Search, Truck } from "lucide-react";
import { requireBusinessActionV1 } from "@/modules/authz";
import { getVehicles } from "@/modules/vehicles/queries";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { CreateVehicleButton, EditVehicleButton } from "./VehicleActionsClient";
import styles from "./page.module.css";

export const metadata = {
  title: "Danh mục xe | Thuận Phúc Track Order",
  description: "Quản lý danh sách phương tiện dùng để điều phối giao hàng.",
};

export default async function VehicleSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string }>;
}) {
  await requireBusinessActionV1(BUSINESS_ACTIONS.VEHICLE.CATALOG_MANAGE_PAGE_VIEW, undefined);
  const params = await searchParams;
  const search = params.search?.trim() ?? "";
  const vehicles = await getVehicles(search);

  return (
    <section className={styles.container}>
      <div className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <h1 className={styles.title}>
            <Truck size={24} className={styles.titleIcon} aria-hidden="true" />
            Danh sách phương tiện vận chuyển
          </h1>
          <p className={styles.description}>
            Khai báo xe một lần để điều phối chỉ cần chọn khi xử lý đơn hàng.
          </p>
        </div>
        <CreateVehicleButton />
      </div>

      <div className={styles.toolbar}>
        <form method="GET" action="/settings/vehicles" className={styles.searchForm}>
          <div className={styles.searchWrapper}>
            <Search size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              name="search"
              defaultValue={search}
              placeholder="Tìm tên xe, biển số, loại xe..."
              className={styles.searchInput}
            />
          </div>
          <button type="submit" className={styles.searchButton}>Tìm kiếm</button>
          {search && (
            <Link href="/settings/vehicles" className={styles.resetLink} prefetch={false}>
              Xóa bộ lọc
            </Link>
          )}
        </form>
      </div>

      <div className={styles.tableCard}>
        <div className={styles.statsBar}>
          Hiển thị {vehicles.length} xe{search ? ` phù hợp với “${search}”` : ""}
        </div>
        {vehicles.length === 0 ? (
          <div className={styles.emptyState}>
            <Truck size={40} aria-hidden="true" />
            <h2>{search ? "Không tìm thấy xe" : "Chưa có xe trong danh mục"}</h2>
            <p>{search ? "Hãy thử một từ khóa khác." : "Thêm xe đầu tiên để bắt đầu chọn nhanh khi điều phối."}</p>
          </div>
        ) : (
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Xe</th>
                  <th>Loại xe</th>
                  <th>Tải trọng</th>
                  <th>Trạng thái</th>
                  <th>Cập nhật</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {vehicles.map((vehicle) => (
                  <tr key={vehicle.id}>
                    <td>
                      <div className={styles.vehicleCell}>
                        <span className={styles.vehicleName}>{vehicle.name}</span>
                        <span className={styles.licensePlate}>{vehicle.licensePlate}</span>
                        {vehicle.note && <span className={styles.note}>{vehicle.note}</span>}
                      </div>
                    </td>
                    <td>{vehicle.vehicleType}</td>
                    <td>{vehicle.capacity || "—"}</td>
                    <td>
                      <span className={`${styles.badge} ${vehicle.isActive ? styles.activeBadge : styles.inactiveBadge}`}>
                        {vehicle.isActive ? "Đang hoạt động" : "Ngừng sử dụng"}
                      </span>
                    </td>
                    <td>{formatDateTime(vehicle.updatedAt)}</td>
                    <td><EditVehicleButton vehicle={vehicle} /></td>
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
