# Kế hoạch hoàn thiện nền tảng quản lý dung lượng Supabase

Trạng thái: **Đã chốt kế hoạch, chưa triển khai**  
Phạm vi: Supabase Database, Supabase Storage và ứng dụng Next.js  
Trang quản trị dự kiến: `/settings/storage`

## 1. Mục tiêu và quyết định đã chốt

Xây module `storage-management` để:

- Theo dõi dung lượng Database, từng Storage bucket, tốc độ tăng trưởng, object được theo dõi và object mồ côi.
- Xoá một lần N đơn hàng cũ nhất để giải phóng dung lượng ngay khi cần.
- Xoá một lần N ảnh giao hàng cũ nhất của nhiều đơn hàng nhưng vẫn giữ Order sống.
- Tự động dọn ảnh, Order và dữ liệu vận hành theo retention do admin cấu hình.
- Xử lý bằng batch và durable cleanup queue; thao tác bắt đầu ngay và tự retry khi Supabase Storage lỗi.
- Không hiển thị soft budget như quota thật của gói Supabase.
- Không ước tính số MB Database giải phóng theo từng Order; chỉ hiển thị số row liên quan và Storage bytes.

Quyền sử dụng:

- `system_setting:view_manage`: xem dashboard, cập nhật ngân sách/retention, theo dõi cleanup và retry job đã được phê duyệt.
- `order:delete`: xoá Order, xoá hàng loạt Order và xoá hàng loạt ảnh giao hàng.
- Không tạo permission mới.

Các quyết định UX:

- Không yêu cầu nhập lại order code.
- Một lần submit, disable double-click và dùng UUID idempotency.
- Số lượng xoá là numeric input tùy chỉnh; chips chỉ là gợi ý.
- Tuổi tối thiểu lấy từ Settings và hiển thị read-only trong form cleanup.
- Một notification tổng hợp cho mỗi batch; bulk delete không phát notification riêng cho từng Order.

## 2. Preflight trước khi sửa mã nguồn

Trước khi tạo migration:

1. Kiểm tra `git status` và bảo toàn mọi thay đổi hiện có của người dùng.
2. Đối chiếu tên enum, quan hệ, `onDelete` và index thực tế trong Prisma.
3. Kiểm tra cấu trúc `OrderStatusLog`, `NotificationEvent`, payment audit và các hằng số bucket hiện tại.
4. Xác định các cleanup cron cũ để một retention policy không bị chạy hai lần.
5. Ghi baseline:
   - Database physical size.
   - Dung lượng và object count từng bucket.
   - Số terminal Order chưa có `terminalAt`.
   - Số Order/payment có financial blocker.
6. Không bật bất kỳ auto policy mới nào trong migration.

## 3. Schema, settings và migration

### 3.1. Order terminal time

Thêm vào `Order`:

```prisma
terminalAt DateTime?

@@index([orderStatus, terminalAt, id])
```

Quy tắc cập nhật:

- Chuyển từ non-terminal sang `DELIVERED` hoặc `CANCELLED`: đặt `terminalAt = now`.
- Chuyển từ terminal sang non-terminal: đặt `terminalAt = null`.
- Chuyển giữa hai terminal status: đặt lại `terminalAt = now`.
- Auto Order retention chỉ chọn Order có `terminalAt != null`.

Backfill:

1. `DELIVERED`: dùng `deliveredAt` nếu có.
2. `CANCELLED`: lấy status log gần nhất chuyển vào `CANCELLED`.
3. Fallback: `updatedAt`.

Manual Order deletion tính tuổi theo `createdAt`. Auto Order deletion tính tuổi theo `terminalAt`.

### 3.2. StorageRetentionSettings

Tạo singleton có ID cố định, typed columns, `updatedById`, timestamps và optimistic `version`.

Ngân sách:

- `storageSoftLimitBytes`: nullable `BigInt`.
- `databaseSoftLimitBytes`: nullable `BigInt`.
- Threshold mặc định 70/85/95%.
- Validation: `1 <= warning < critical < emergency <= 100`.
- Public contracts truyền byte dưới dạng chuỗi thập phân để tránh lỗi JSON với JavaScript `bigint`.

Manual cleanup:

- Order tối thiểu 180 ngày; default batch 100; configured max mặc định 5.000.
- Ảnh tối thiểu 90 ngày; default batch 500; configured max mặc định 10.000.

Auto policies mới, tất cả mặc định tắt:

- Orphan grace 24 giờ.
- Delivery photo 180 ngày, batch 500.
- `CANCELLED` 365 ngày, batch 100.
- `DELIVERED` 730 ngày, batch 100.
- `autoPhotoOrderScope`: `TERMINAL_ONLY | ALL_ORDERS`, mặc định `TERMINAL_ONLY`.

Operational retention:

- Payment evidence/raw/ticket 90 ngày; giữ logic hiện tại.
- Notification 180 ngày.
- Push delivery/subscription 30 ngày; giữ logic hiện tại.
- Expired/revoked tracking token thêm 30 ngày.
- Completed batch audit và usage snapshot 365 ngày.

Validation chung:

- Số ngày: 1–3.650.
- Grace: 1–720 giờ.
- Default batch không vượt configured maximum.
- Hard ceiling: 10.000.

### 3.3. Batch types và state machine

Batch types:

```text
ORDER_SINGLE
ORDER_BULK
PHOTO_BULK
AUTO_RETENTION
OPERATIONAL_RETENTION
ORPHAN_CLEANUP
```

`ORDER_SINGLE` cho phép thao tác xoá Order hiện tại dùng chung durable queue nhưng vẫn giữ notification nghiệp vụ riêng.

Batch statuses:

```text
PENDING
PROCESSING
WAITING_STORAGE
COMPLETED
PARTIAL
FAILED
```

Quy tắc terminal status:

- `COMPLETED`: đạt đủ N lần xoá thành công hoặc policy đã xử lý hết phạm vi và không còn storage job chưa hoàn tất.
- `PARTIAL`: hết candidate trước N, có lỗi vĩnh viễn, job `SKIPPED` hoặc `DEAD`.
- Blocker không làm batch partial nếu worker vẫn tìm được đủ N Order khác.
- `FAILED`: lỗi hệ thống hoặc quyền bị thu hồi khiến batch không thể tiếp tục.

### 3.4. DataDeletionBatch

Lưu:

- UUID, type, trigger và status.
- `requestId` cho manual idempotency; unique theo `(requesterId, requestId)`.
- Nếu cùng request ID nhưng payload khác thì trả conflict.
- `dedupeKey` cho maintenance, ví dụ `maintenance:<date-HCM>:<policy>`.
- Filter, cutoff, setting version và authorization scope snapshot.
- Cursor `(scanCursorAt, scanCursorId)` và `scanExhaustedAt`.
- Lease `lockedAt`, `lockedBy`; reclaim quá 5 phút.
- Requested/completed/skipped/failed counts.
- Row/object count, estimated bytes và confirmed freed bytes.
- Requester, timestamps, lỗi cuối và summary notification ID.

Batch không có FK bắt buộc tới Order để audit tồn tại sau hard-delete.

### 3.5. DataDeletionItem

Lưu target snapshot, order code/version, row/object counts, bytes và lỗi.

- Unique `(batchId, targetType, targetKey)`.
- Status gồm pending/processing/retry/completed/skipped/failed.
- Có `attemptCount`, `nextAttemptAt`, `lockedAt`, `lockedBy`.
- Database transient error retry tối đa 5 lần, exponential backoff trần 15 phút.
- Lỗi nghiệp vụ như blocker, version change hoặc permission scope mismatch chuyển `SKIPPED`.

Worker chỉ chọn target mới khi:

```text
completed + pending/retrying < requestedCount
```

Nhờ đó item retry thành công muộn không làm số lần xoá vượt quá N.

### 3.6. StorageDeletionJob

Lưu:

- Bucket/path và item.
- Object size dự kiến.
- Storage object ID, `updated_at` hoặc ETag nếu đọc được.
- Reference type/ID.
- Status, attempt, backoff, lease và lỗi.

Statuses:

```text
PENDING
PROCESSING
RETRY
COMPLETED
SKIPPED
DEAD
```

Không dùng unique vĩnh viễn `(bucket, objectPath)`, vì cùng path có thể được tạo lại sau khi job cũ hoàn thành.

Thay bằng:

- Unique `(itemId, bucket, objectPath)` trong Prisma.
- Partial unique index bằng SQL cho `(bucket, objectPath)` khi status thuộc `PENDING | PROCESSING | RETRY`.

Trước khi xoá/retry:

- Kiểm tra path không được record mới tham chiếu.
- So sánh object identity; nếu path đã được ghi đè thì chuyển `SKIPPED`, không xoá.
- Với orphan job, recheck object vẫn orphan ngay trước khi gọi Storage API.

### 3.7. DataDeletionAffectedOrder

Thêm bảng hỗ trợ để một photo batch chỉ tạo đúng một `OrderStatusLog` cho mỗi Order:

- `batchId`.
- Snapshot `orderId`, `orderCode`.
- `photoCount`, `bytes`.
- `statusLogId` nullable.
- Unique `(batchId, orderId)`.

Khi cùng batch xoá thêm ảnh của Order đó, increment count/bytes và cập nhật log hiện tại thay vì tạo log mới.

Nếu `OrderStatusLog` chưa có chỗ chứa metadata cleanup, thêm nullable `action` và `metadata`; không tạo transition trạng thái giả.

### 3.8. StorageUsageSnapshot và heartbeat

`StorageUsageSnapshot` lưu:

- Capture ID.
- Resource `DATABASE | BUCKET`.
- Bucket nullable.
- Bytes, object count nullable và `capturedAt`.

Trend 7/30/90 ngày sử dụng total size. Tracked/orphan breakdown được tính live ở phiên bản đầu.

Thêm `StorageWorkerHeartbeat`, keyed theo `PROCESS | MAINTENANCE`:

- `lastStartedAt`.
- `lastSucceededAt`.
- `lastFailedAt`.
- `lastError`.

### 3.9. Permission migration

Không thêm permission. Migration production và seed cùng cập nhật:

- `system_setting:view_manage`: “Xem và quản lý cấu hình hệ thống, ngân sách lưu trữ, retention và trạng thái cleanup.”
- `order:delete`: “Xoá đơn hàng cùng dữ liệu vận hành và ảnh liên quan; xoá hàng loạt ảnh giao hàng.”

Thêm menu “Dung lượng & lưu trữ” dưới Settings, yêu cầu `system_setting:view_manage`.

## 4. Public contracts và giao diện

### 4.1. Dashboard `/settings/storage`

Hiển thị:

- `pg_database_size(current_database())`.
- Top relations với table bytes, index bytes và total bytes.
- Dung lượng/object count từng bucket từ `storage.objects`, chỉ đọc metadata schema.
- Tracked bytes, orphan bytes và queue counts.
- Trend 7/30/90 ngày.
- Recent batch progress.
- Soft-budget remaining.
- Worker/maintenance health.

Nếu chưa cấu hình budget, hiển thị “Chưa cấu hình ngân sách”; không gọi đây là quota Supabase.

Postgres physical size có thể chưa giảm ngay sau delete vì phụ thuộc autovacuum và page reuse. UI phải giải thích điều này và không báo freed Database MB theo Order.

### 4.2. Settings action

`updateStorageRetentionSettingsAction(input)`:

- Yêu cầu `system_setting:view_manage`.
- Validate toàn bộ input và `version`.
- Stale version trả typed conflict.
- Revalidate `/settings/storage`.
- Candidate/estimate summary tự cập nhật sau khi lưu; không có dry-run button riêng.

### 4.3. Bulk Order contracts

```text
getBulkOrderDeletionEstimate({ statuses, count })
startBulkOrderDeletionAction({ requestId, statuses, count })
getDeletionBatchStatus({ batchId })
```

Eligibility:

```text
createdAt <= now - manualOrderMinAgeDays
orderStatus IN selectedStatuses
thuộc authorization scope
```

Sort ổn định:

```text
createdAt ASC, id ASC
```

Form:

- Status mặc định tất cả và cho chọn mọi `OrderStatus`.
- Tuổi từ setting, read-only.
- Numeric count trong configured maximum.
- Chips 50/100/500/1.000.
- Hiển thị số đơn phù hợp, có thể xoá, blocker, số operation dự kiến xoá, ảnh/Storage bytes và row liên quan.

Estimate là snapshot tại `estimatedAt`; action vẫn recheck trong transaction.

### 4.4. Bulk photo contracts

```text
getBulkPhotoDeletionEstimate(...)
startBulkPhotoDeletionAction(...)
getDeletionBatchStatus({ batchId })
```

Cho phép:

- `BEFORE_DELIVERY`.
- `AFTER_DELIVERY`.
- `RECEIPT`.

Luôn loại trừ `CONFIRM_RECEIPT_PAYMENT` ở cả validation và query.

Sort:

```text
DeliveryPhoto.createdAt ASC, DeliveryPhoto.id ASC
```

Form có numeric input và chips 100/500/1.000/5.000. Bulk photo dùng `order:delete`, được phép xử lý mọi Order status và không áp dụng `photoLocked`; rule đó chỉ giữ cho single-photo delete hiện tại.

### 4.5. Progress UX

- Start action tạo batch và xử lý ngay trong deadline khoảng 40 giây.
- Client poll 2–3 giây khi đang chạy, giảm tần suất sau đó và dừng ở terminal status.
- Không typed confirmation.
- Disable submit sau lần bấm đầu.
- Hiển thị rõ metadata đã xoá nhưng Storage còn retry là trạng thái bình thường của durable cleanup.

## 5. Shared deletion engine

### 5.1. Order purge transaction

Single-delete và bulk-delete dùng cùng service.

Với mỗi Order:

1. Lock Order và recheck version.
2. Recheck requester permission/scope.
3. Kiểm tra financial blocker.
4. Capture ảnh và tạo `StorageDeletionJob`.
5. Xoá `UserNotification` thuộc Order; `PushDelivery` cascade.
6. Xoá `NotificationEvent` chỉ khi event thuộc riêng Order đó.
7. Xoá payment data theo positive allowlist an toàn.
8. Xoá upload ticket, provider request `CANCELLED` và draft payment intent.
9. Xoá Order; `OrderStatusLog`, `DeliveryPhoto`, `TrackingToken` cascade.
10. Commit item stats độc lập với Order.

Financial blockers:

- Bank transaction.
- Payment allocation.
- Submitted evidence.
- Payment review.
- Audit có `bankTransactionId`.
- Audit tài chính đã xác nhận/phê duyệt/từ chối/reconcile/dispute.
- Provider request chưa `CANCELLED`.

Không áp dụng quy tắc “audit không critical thì xoá”. Chỉ xoá theo allowlist draft/non-financial đã kiểm tra; audit type chưa biết được giữ lại và có thể trở thành blocker.

Batch tiếp tục scan sau blocker hoặc version change cho tới khi đủ N lần xoá thành công hoặc hết candidate.

### 5.2. Single-order delete

- Giữ API và notification nghiệp vụ hiện tại.
- Tạo batch nội bộ `ORDER_SINGLE`.
- Xử lý DB metadata đồng bộ.
- Storage lỗi sau commit không làm request thất bại; durable queue tiếp tục retry.
- Không phát thêm cleanup summary cho `ORDER_SINGLE`.

### 5.3. Photo purge transaction

- Lock và recheck `DeliveryPhoto`.
- Tạo storage job.
- Xoá metadata ảnh.
- Upsert `DataDeletionAffectedOrder`.
- Tạo/cập nhật đúng một status log cho mỗi Order trong batch.
- Order vẫn sống.

## 6. Worker và retry

### 6.1. Process route

`POST /api/internal/storage/process`:

- Node runtime, `maxDuration = 60`.
- Bearer `CRON_SECRET`; không thêm secret mới.
- Distributed rate limit.
- Chạy mỗi phút.
- Deadline nội bộ khoảng 45–50 giây.
- Reclaim lock quá 5 phút.
- Claim bằng `FOR UPDATE SKIP LOCKED`.

Thứ tự xử lý:

1. Retry Database items tới hạn.
2. Scan pending batches cần thêm candidate.
3. Claim và drain Storage jobs.
4. Finalize batches.
5. Tạo summary notification idempotently.
6. Ghi heartbeat.

Storage API:

- Group theo bucket.
- Tối đa 1.000 path mỗi `remove()` call.
- Object không tồn tại được coi là idempotent success.
- Exponential backoff có jitter, trần 6 giờ.
- Tối đa 10 network attempts rồi `DEAD`.

`estimatedBytes` là snapshot. `freedBytes` chỉ tăng khi Storage API xác nhận xử lý thành công; không trộn hai số này.

Dashboard có action “Thử lại job lỗi”. Action yêu cầu `system_setting:view_manage` và chỉ requeue target đã được phê duyệt trước đó, không mở rộng phạm vi xoá.

### 6.2. Authorization của background worker

Manual batch lưu requester và authorization scope tại thời điểm tạo.

Trước mỗi lease worker:

1. Kiểm tra requester vẫn có `order:delete`.
2. Tính giao giữa current scope và stored scope.
3. Không xử lý target ngoài giao đó.
4. Nếu quyền đã bị thu hồi, dừng phần còn lại với `PERMISSION_REVOKED`.

System-triggered batch không cần user session và dùng system actor nullable trong audit/log.

## 7. Auto retention và maintenance

`POST /api/internal/storage/maintenance` chạy hằng ngày lúc 02:30 Asia/Ho_Chi_Minh, tương đương 19:30 UTC ngày hôm trước đối với cron UTC.

Mỗi policy dùng deterministic key:

```text
maintenance:<date-HCM>:<policy>
```

Do đó cron gọi trùng không tạo batch trùng.

Thứ tự maintenance:

1. Usage snapshot.
2. Existing payment retention.
3. Existing push retention.
4. Operational Database retention.
5. Orphan policy nếu bật.
6. Photo policy nếu bật.
7. Cancelled Order policy nếu bật.
8. Delivered Order policy nếu bật.

Mỗi run tạo tối đa một batch cho mỗi policy đang bật.

Auto photo:

- Tuổi theo `DeliveryPhoto.createdAt`.
- Mặc định chỉ ảnh của terminal Order.
- Không bao giờ chọn `CONFIRM_RECEIPT_PAYMENT`.

Auto Order:

- Chỉ `CANCELLED` và `DELIVERED`.
- Tuổi theo `terminalAt`.
- Financial blockers vẫn áp dụng.

Payment/push cleanup gọi lại service hiện có; cron production chỉ có một owner để tránh chạy trùng.

## 8. Orphan cleanup

Phiên bản đầu chỉ tự xoá ở bucket/path đã biết, không tự xử lý bucket lạ.

Delivery photos:

```text
orders/...
không có DeliveryPhoto tham chiếu
coalesce(updated_at, created_at) < now - grace
```

Payment evidence:

- Không có `PaymentEvidenceFile`.
- Không có upload ticket active và chưa hết hạn.
- Không có submission/review đang sử dụng path.

Quy trình:

1. Query `storage.objects` read-only.
2. Snapshot identity của object.
3. Tạo orphan item/job.
4. Worker recheck reference và identity.
5. Xoá bằng Supabase Storage API.

Không `DELETE` hoặc sửa metadata trực tiếp trong schema `storage`.

## 9. Operational Database retention

Chạy theo batch nhỏ và stable cursor; không tự chạy `VACUUM FULL`.

- Xoá `UserNotification` quá cutoff; `PushDelivery` cascade.
- Sau đó xoá `NotificationEvent` cũ không còn recipient.
- Xoá terminal push delivery và inactive subscription theo cutoff.
- Payment evidence/raw/ticket gọi logic retention hiện tại.
- `MutationIdempotency` khi `expiresAt < now`.
- `RateLimitBucket` khi `resetAt < now`.
- Tracking token expired/revoked quá configured grace.
- Completed deletion audit và usage snapshots quá retention.

Không tự purge:

- Batch còn chạy.
- Job `DEAD` chưa được xử lý.
- Financial ledger/audit.
- `OrderStatusLog` của Order còn sống.

## 10. Notification tổng hợp

Thêm event:

```text
system.storage_cleanup_completed
```

Audience mặc định có `system_setting:view_manage`, `excludeActor = false`.

Payload snapshot:

- Batch type và trigger.
- Requested/completed/skipped/failed.
- Order/photo/object count.
- Estimated và confirmed freed bytes.
- Có `DEAD` job hay không.
- Link tới batch/dashboard.

Quy tắc:

- Manual bulk luôn có summary, kể cả không tìm thấy dữ liệu.
- Auto chỉ phát nếu có affected/skipped/failed item; no-op không phát.
- `ORDER_SINGLE` giữ notification cũ, không phát cleanup summary.
- Dedupe theo batch để chỉ tạo một event.

## 11. Internal health route

`GET /api/internal/storage/health` yêu cầu Bearer `CRON_SECRET`.

Trả `503` khi:

- Có `DEAD` job.
- Oldest pending/retry quá 15 phút.
- Process worker không thành công quá 15 phút trong khi queue có việc.
- Maintenance hoặc usage snapshot cũ quá 36 giờ.

Nếu queue rỗng, process heartbeat cũ không tự gây 503; maintenance freshness vẫn được kiểm tra.

## 12. Tests và tiêu chí nghiệm thu

### 12.1. Unit và contract

- Setting defaults, range, threshold order, max/default constraints và version conflict.
- BigInt serialization.
- Cutoff, status, scope và stable ordering.
- Manual Order dùng `createdAt`; auto terminal Order dùng `terminalAt`.
- Photo type exclusion.
- Retry/backoff, stale lock reclaim và idempotency.
- Permission mapping.

### 12.2. Deletion integration

- Yêu cầu 100 Order, gặp 12 blockers và vẫn tiếp tục tới đủ 100 success.
- Hết candidate trước N trả `PARTIAL` đúng count.
- Version thay đổi sau estimate/selection bị skip.
- Order purge dọn notification, push, event, status log, tracking, photo và draft payment đúng thứ tự.
- Financial ledger/evidence/review luôn chặn.
- Bulk photo qua nhiều Order giữ Order sống và tạo một log/Order/batch.
- `CONFIRM_RECEIPT_PAYMENT` không bao giờ vào bulk photo.
- Single-delete giữ notification cũ và dùng durable Storage queue.

### 12.3. Worker và Storage

- Success, transient failure, missing object, partial bucket failure và `DEAD`.
- Object identity/reference conflict chuyển `SKIPPED` và không xoá.
- Hai worker không xử lý trùng item/path.
- Request kết thúc giữa batch được cron tiếp tục.
- Summary notification chỉ tạo một lần.
- Orphan grace và active ticket bảo vệ object hợp lệ.

### 12.4. Metrics và retention

- Database/bucket size và relation breakdown.
- Tracked/orphan count.
- Notification/push/payment/idempotency/rate-limit/tracking cleanup đúng cutoff.
- Financial audit không bị operational retention tác động.
- Audit/snapshot cleanup ở configured retention.
- Health trả 503 đúng điều kiện.

### 12.5. Quality gate

Chạy đầy đủ:

```text
lint:check
lint:boundaries
typecheck
Prisma validate
tests
build
```

## 13. Trình tự triển khai

### Giai đoạn 1 — nền tảng

- Prisma schema/migration.
- `terminalAt` backfill và transition updates.
- Settings singleton.
- Batch/item/job/affected-order/heartbeat.
- Permission descriptions.

### Giai đoạn 2 — deletion engine

- Shared Order purge.
- Photo purge.
- Durable Storage queue/retry.
- Refactor single-order delete.
- Batch finalization và notification.

### Giai đoạn 3 — public contracts và UI

- Dashboard metrics.
- Settings action.
- Estimate/start/status actions.
- Manual cleanup forms.
- Progress/dead-job retry UI.
- Navbar entry.

### Giai đoạn 4 — automation

- Process route.
- Maintenance route.
- Health route.
- Orphan cleanup.
- Operational retention.
- Usage snapshots.

### Giai đoạn 5 — verification

- Unit/contract/integration/concurrency/auth tests.
- Full quality gate.
- Review migration và production runbook.

## 14. Production rollout

1. Backup/clone Database.
2. Xuất riêng các Storage object quan trọng vì Database backup không chứa object.
3. Deploy migration và backfill; mọi auto policy mới giữ tắt.
4. Deploy process cron, maintenance cron, health và dashboard.
5. Smoke-test single Order và manual batch nhỏ ở staging/mock.
6. Production chạy manual batch nhỏ và theo dõi queue tới khi sạch.
7. Bật lần lượt orphan, photo và cancelled policy.
8. `DELIVERED` tiếp tục tắt mặc định cho tới khi có đủ số liệu thực tế.
9. Theo dõi dead jobs, queue lag, Storage bytes và Database bloat.

## 15. Mặc định cuối cùng

- Manual Order có thể chọn mọi status, tuổi theo `createdAt`.
- Auto Order chỉ chọn `DELIVERED/CANCELLED`, tuổi theo `terminalAt`.
- Manual/auto photo tính tuổi theo `DeliveryPhoto.createdAt`.
- Batch tiếp tục scan tới đủ N success hoặc hết candidate.
- Blocker/version change được ghi `SKIPPED` và không làm dừng toàn batch.
- Không typed confirmation; một submit và idempotency.
- Một summary notification/batch, trừ `ORDER_SINGLE`.
- Audit/snapshot mặc định giữ 365 ngày.
- Existing payment retention 90 ngày và push retention 30 ngày tiếp tục hoạt động.
- Auto orphan/photo/cancelled/delivered mới đều mặc định tắt.
- Không hiển thị Database freed MB theo Order; chỉ row count và Storage bytes.
- Không sửa hoặc xoá trực tiếp metadata trong `storage.objects`.
