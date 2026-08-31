import { describe, expect, it } from "vitest";
import { formatVehicleInfo } from "./presentation";

describe("formatVehicleInfo", () => {
  it("tạo nhãn chọn xe đầy đủ và chuẩn hóa biển số", () => {
    expect(formatVehicleInfo({
      name: "Xe tải 01",
      licensePlate: "51c-123.45",
      vehicleType: "Tải thùng",
      capacity: "1.5 tấn",
    })).toBe("51C-123.45 · Xe tải 01 · Tải thùng · 1.5 tấn");
  });

  it("bỏ qua tải trọng khi không có dữ liệu", () => {
    expect(formatVehicleInfo({
      name: "Xe máy 02",
      licensePlate: "59-X1 123.45",
      vehicleType: "Xe máy",
      capacity: null,
    })).toBe("59-X1 123.45 · Xe máy 02 · Xe máy");
  });
});
