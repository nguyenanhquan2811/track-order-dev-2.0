import "server-only";
import type { BusinessAction, BusinessActionContextMap } from "./business-actions";
import { authorizeBusinessAction } from "./authorize-business-action.server";
import type { AuthorizationSubject } from "./subject";

/**
 * Adapter dành cho Server Component cần capability UI thay vì decision đầy đủ.
 *
 * File này là `server-only`: UI chỉ nên nhận boolean đã resolve cho đúng actor và
 * context, không nhận permission list rồi tự dựng lại policy ở client.
 */

/**
 * Rút gọn `AuthorizationDecision` của một action thành boolean capability.
 *
 * Kết quả phù hợp để quyết định render/disable control tại thời điểm page render,
 * nhưng không phải authorization proof cho mutation. Server Action vẫn phải load
 * actor/record mới nhất và gọi kernel lại để tránh stale UI hoặc request giả mạo.
 *
 * @param subject Actor đã được server load.
 * @param action Business action cần biểu diễn trên UI.
 * @param context Context đúng action, thường là snapshot record đang render.
 */
export function resolveCapability<Action extends BusinessAction>(
  subject: AuthorizationSubject,
  action: Action,
  context: BusinessActionContextMap[Action]
): boolean {
  return authorizeBusinessAction(subject, action, context).allowed;
}

/**
 * Resolve cùng một action cho nhiều target/context đã được load theo batch.
 *
 * Hàm không query database; mục tiêu là tránh mô hình N+1 khi một page cần tính
 * capability cho nhiều row/ảnh. Caller batch-load dữ liệu trước, sau đó nhận
 * `ReadonlyMap` để ghép kết quả về DTO theo ID. ID chỉ là khóa tương quan và không
 * tham gia quyết định authorization.
 *
 * Ví dụ trang order detail truyền toàn bộ ảnh cùng action `ORDER.PHOTO_DELETE`,
 * nhưng mỗi ảnh có `uploadedById`/`photoKind` riêng nên nhận boolean riêng.
 *
 * @param subject Actor dùng chung cho toàn bộ batch.
 * @param action Một business action dùng chung cho mọi target.
 * @param targets Danh sách khóa target và context tương ứng đã load ở server.
 * @returns Map bất biến theo contract, với `target.id` làm key và allow/deny làm value.
 */
export function resolveCapabilitiesBatch<Action extends BusinessAction, Id extends string | number>(
  subject: AuthorizationSubject,
  action: Action,
  targets: readonly {
    id: Id;
    context: BusinessActionContextMap[Action]
  }[]
): ReadonlyMap<Id, boolean> {
  return new Map(targets.map(({ id, context }) => [id, resolveCapability(subject, action, context)]));
}
