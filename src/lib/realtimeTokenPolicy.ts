/**
 * Realtime chỉ truyền tín hiệu cập nhật; dữ liệu nghiệp vụ vẫn phải qua API có
 * kiểm tra session/permission trực tiếp từ DB. TTL 30 phút giảm tải refresh,
 * sessionVersion và authorizationVersion trong RLS chặn token cũ ngay khi
 * session bị thu hồi hoặc role/permission thay đổi.
 */
export const REALTIME_TOKEN_TTL_SECONDS = 30 * 60;

/**
 * time để refresh realtime token trước khi nó hết hạn
 * time này nhỏ hơn 
 */
export const REALTIME_TOKEN_REFRESH_MARGIN_MS = 25 * 60 * 1000;
