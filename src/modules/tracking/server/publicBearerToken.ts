import "server-only";

import { publicResult } from "../domain/publicResult";

export function readPublicTrackingBearer(authorization: string | null) {
  if (!authorization?.startsWith("Bearer ")) {
    return publicResult.failure(400, "Thiếu thông tin xác thực của link theo dõi.");
  }
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) {
    return publicResult.failure(400, "Thiếu thông tin xác thực của link theo dõi.");
  }
  return publicResult.success(token, "Đã đọc thông tin xác thực link theo dõi.");
}
