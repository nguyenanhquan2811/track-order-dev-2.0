const rateLimitStore = new Map<string, { count: number; resetTime: number }>();

// Rate limit config
const RATE_WINDOW_MS = 60_000; // 60 seconds 

/**
 * Kiểm tra rate limit theo IP + group key cố định.
 * groupKey phải là nhãn cố định ("public", "auth")
 * - public: dành cho các route công khai, không yêu cầu đăng nhập
 * - auth: dành cho các route yêu cầu đăng nhập
 * 
 * @param ip {string} ip - địa chỉ IP
 * @param groupKey {string} groupKey - khóa nhóm
 * @param limit {number} limit - giới hạn request trong 1 phút
 * @returns {{limited: boolean, retryAfterMs: number}} {limited: boolean, retryAfterMs: number} - đối tượng chứa thông tin rate limit
 * @returns {boolean} limited - true nếu bị giới hạn, false nếu không bị giới hạn
 * @returns {number} retryAfterMs - số ms cần chờ để reset rate limit
 * @note do chỉ sử dụng tại proxy và server action, nên không bị ảnh hưởng bởi nhau, 
 * nếu chấp nhận "đủ tốt, không cần chính xác 100%" thì giữ nguyên không sao.
 */
export default function isRateLimited(
    ip: string,
    groupKey: string,
    limit: number
): { limited: boolean; retryAfterMs: number } {
    const now = Date.now();
    const key = `${ip}:${groupKey}`;

    const record = rateLimitStore.get(key);

    if (!record || now > record.resetTime) {
        rateLimitStore.set(key, {
            count: 1,
            resetTime: now + RATE_WINDOW_MS,
        });
        return { limited: false, retryAfterMs: 0 };
    }

    if (record.count >= limit) {
        return { limited: true, retryAfterMs: record.resetTime - now };
    }

    record.count++;
    return { limited: false, retryAfterMs: 0 };
}

/**
 * Dọn dẹp các entry hết hạn khỏi store.
 * Chỉ chạy mỗi CLEANUP_INTERVAL requests để tránh duyệt Map mỗi request.
 */

export function CleanupRateLimitStore() {
    const now = Date.now();
    for (const [key, record] of rateLimitStore.entries()) {
        if (now > record.resetTime) {
            rateLimitStore.delete(key);
        }
    }
}
