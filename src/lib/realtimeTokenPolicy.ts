/**
 * Realtime chỉ truyền tín hiệu cập nhật; dữ liệu nghiệp vụ vẫn phải qua API có
 * kiểm tra session/permission trực tiếp từ DB. TTL 30 phút giảm tải refresh,
 * sessionVersion và authorizationVersion trong RLS chặn token cũ ngay khi
 * session bị thu hồi hoặc role/permission thay đổi.
 */
export const REALTIME_TOKEN_TTL_SECONDS = 30 * 60;

/**
 * Làm mới token trước khi hết hạn 5 phút. Với TTL 30 phút, client sẽ giữ
 * token khoảng 25 phút thay vì đóng/mở channel mỗi 5 phút.
 */
export const REALTIME_TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

/** Chặn vòng lặp refresh quá nhanh khi đồng hồ client lệch so với server. */
export const REALTIME_TOKEN_REFRESH_MIN_DELAY_MS = 30 * 1000;

export function getRealtimeTokenRefreshDelay(
  expiresAt: number,
  now = Date.now(),
): number {
  return Math.max(
    REALTIME_TOKEN_REFRESH_MIN_DELAY_MS,
    expiresAt - now - REALTIME_TOKEN_REFRESH_MARGIN_MS,
  );
}
