export interface VehicleDisplayFields {
  name: string;
  licensePlate: string;
  vehicleType: string;
  capacity?: string | null;
}

/**
 * Chuỗi này được chụp vào đơn hàng để lịch sử không đổi khi danh mục xe được sửa.
 */
export function formatVehicleInfo(vehicle: VehicleDisplayFields): string {
  const details = [vehicle.name, vehicle.vehicleType, vehicle.capacity]
    .map((value) => value?.trim())
    .filter(Boolean);
  return `${vehicle.licensePlate.trim().toLocaleUpperCase("vi-VN")} · ${details.join(" · ")}`;
}
