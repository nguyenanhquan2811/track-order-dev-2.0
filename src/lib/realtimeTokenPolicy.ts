/**
 * Realtime chỉ truyền tín hiệu cập nhật; dữ liệu nghiệp vụ vẫn phải qua API có
 * kiểm tra session/permission trực tiếp từ DB. TTL 30 phút giảm tải refresh,
 * còn sessionVersion trong RLS chặn token cũ ngay khi kết nối lại.
 */
export const REALTIME_TOKEN_TTL_SECONDS = 30 * 60;
export const REALTIME_TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
