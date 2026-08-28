# Auto-confirm Bank Transfer — bàn giao sau Phase 4

> Tài liệu này là mốc lịch sử sau Phase 4. Trạng thái mới nhất và quy trình triển khai nằm tại `docs/payments/production-rollout.md`.

Ngày chốt: 2026-08-28
Phạm vi dừng: hết Phase 4; chưa triển khai Phase 5–8.

## 1. Trạng thái bàn giao

Phase 0–4 đã hoàn thành ở mức source code và quality gate cục bộ. Feature vẫn mặc định tắt hoàn toàn. Không có migration nào được chạy lên database dùng chung/production trong phiên triển khai này và chưa có SePay account thật để chạy provider acceptance test.

`npm run ci` đã PASS sau thay đổi Phase 4:

- ESLint: zero warning/error.
- Boundary/cycle: PASS trên 283 source files.
- TypeScript: PASS.
- Prisma validate: PASS.
- Vitest: 57 test files, 232/232 tests PASS.
- Next.js production build: PASS; các payment route được build thành dynamic server routes.

## 2. Phần đã triển khai

### Phase 0 — baseline và contract

- State matrix payment đã đồng nhất giữa domain, test và UI.
- Order page size khóa tối đa 100.
- Lint lỗi ở `OrdersTable` và `Portal` đã được sửa không đổi UX.
- ADR đã chốt payment boundary, provider identity, retention/hard-delete và public realtime.
- Tài liệu cũ được đánh dấu lịch sử khi mâu thuẫn với schema/migration/implementation mới.

### Phase 1 — OrderActionPanel

- Tách `OrderStatusActions`, `DeliveryActions`, `LegacyPaymentActions` và context version/refresh.
- Mỗi panel có loading, feedback, dirty state và conflict handling độc lập.
- Version trong panel chỉ tăng đơn điệu; realtime không ghi đè form đang dirty.

### Phase 2 — payment foundation

- Thêm toàn bộ payment models/enums/relations vào Prisma.
- Expand migration có DB checks, partial unique indexes, immutable bank identity trigger, append-only audit trigger và evidence file limit trigger.
- Thêm permissions/settings UI/seed; accountant và admin được cấp quyền theo contract.
- Domain thuần cho amount decimal string, PaymentIntent state, exact matcher, manual allocation validation và VietQR Quick Link.
- SePay webhook-v1/API-v2 schemas, normalization, raw-body HMAC verifier và fixture cho numeric webhook ID/UUID API v2.
- Tất cả payment flags mặc định off; shadow mặc định on.

### Phase 3 — amount và PaymentIntent lifecycle

- Non-CASH order mới bắt buộc amount dương và default bank account.
- Tạo Order + initial PaymentIntent snapshot + audit trong cùng transaction/idempotency boundary.
- Sửa amount dùng OCC và atomically supersede intent cũ/tạo intent mới.
- CASH/CANCELLED/PAID đóng active intent theo lifecycle.
- Hard delete bị chặn khi đã có transaction, evidence, review hoặc financial decision; legacy order null amount vẫn đọc được.

### Phase 4 — ingest, matcher, worker và backend workbench

- `POST /api/webhooks/payments/sepay`
  - chỉ chạy khi master + webhook-ingest flags bật;
  - giới hạn raw body 256 KiB;
  - HMAC trên raw body, constant-time compare, replay window ±5 phút;
  - validate JSON contract trước persist;
  - chỉ lưu safe header allowlist;
  - persist durable trước khi process;
  - trả chính xác HTTP 200, body `{"success":true}` sau khi persist;
  - lỗi immediate process được giữ lại để worker retry.
- Canonical ingest:
  - alias unique theo provider + namespace + external ID;
  - webhook integer ID và API-v2 UUID không bị trộn namespace;
  - advisory transaction lock theo composite correlation;
  - cross-source exact composite account/reference/time/direction/amount/content;
  - ambiguous correlation fail-safe thành review case.
- Exact matcher:
  - chỉ dùng `code` khớp exact `BH` + 3–5 chữ số;
  - lock theo Order → PaymentIntent → BankTransaction rồi re-check invariant;
  - unknown/missing/ambiguous/under/over/split/superseded/cancelled/already-paid/above-limit đều không auto-approve;
  - auto path không aggregate và không nhận transaction đã allocated/prior transaction;
  - successful auto-confirm ghi allocation, intent/order status, order log, immutable audit, notification inbox và push outbox trong cùng transaction;
  - realtime/push chỉ publish sau commit.
- Worker APIs, cùng `PAYMENT_WORKER_SECRET` Bearer auth:
  - `POST /api/internal/payments/process`: claim `FOR UPDATE SKIP LOCKED`, reclaim lock cũ, retry một phút, tối đa tám lần;
  - `POST /api/internal/payments/reconcile`: SePay API v2 `since_id`, inbound/per-page 100/ISO, retry HTTP 429/5xx, cùng canonical ingest path;
  - `GET /api/internal/payments/health`: worker state, webhook freshness, inbox lag, review queue size và oldest unreconciled timestamp.
- Backend read model `getPaymentReviewQueue` đã sẵn sàng cho UI Phase 7:
  - global open cases, failed inbox không có canonical transaction và unreconciled age;
  - mọi BigInt là decimal string, timestamp là ISO;
  - raw body/header chỉ có khi actor có `payment:transaction:raw:view`.

## 3. File và boundary chính

- Schema: `prisma/schema.prisma`.
- Expand migration: `prisma/migrations/20260828120000_auto_confirm_payment_foundations/migration.sql`.
- Contract hiện hành: `docs/payments/implementation-contract.md` (đã được payOS-first refactor sau mốc lịch sử này).
- Domain: `src/modules/payments/domain`.
- SePay adapter/fixtures: `src/modules/payments/providers/sepay`.
- Intent lifecycle: `src/modules/payments/application/intentLifecycle.ts`.
- Ingest/matcher: `src/modules/payments/application/ingest.ts`, `processTransaction.ts`.
- Workers/reconciliation/health: `src/modules/payments/application/worker.ts`, `reconciliation.ts`.
- Backend workbench read model: `src/modules/payments/application/reviewQueue.ts`.
- Public module facades: `src/modules/payments/webhooks.ts`, `workers.ts`, `queries.ts`.
- Route handlers: `src/app/api/webhooks/payments/sepay` và `src/app/api/internal/payments`.

## 4. Cấu hình cần thiết

Mẫu đầy đủ đã được thêm vào `.env.example`. Phase 4 cần:

```text
PAYMENT_FEATURE_ENABLED=false
PAYMENT_WEBHOOK_INGEST_ENABLED=false
PAYMENT_AUTO_APPROVAL_ENABLED=false
PAYMENT_SHADOW_MODE=true
SEPAY_WEBHOOK_SECRET=
SEPAY_API_TOKEN=
PAYMENT_WORKER_SECRET=
```

Giữ tất cả flag off khi chỉ deploy schema/code. DB `PaymentSettings.autoApprovalEnabled` cũng mặc định false và không thể vượt environment kill switch.

## 5. Việc chưa được xác nhận bằng môi trường thật

Các mục dưới đây không phải lỗi CI nhưng vẫn là gate bắt buộc trước khi coi Phase 4 runtime/production-ready:

1. Chưa apply expand migration lên database rỗng và clone đại diện có legacy data; chỉ `prisma validate` đã chạy.
2. Chưa chạy DB integration test thật cho duplicate/concurrent webhook, allocation partial unique và hai auto/manual decision đồng thời.
3. Chưa đăng ký SePay Test mode/API token; chưa capture payload thật để xác nhận correlation webhook integer ID ↔ API-v2 UUID/reference.
4. Chưa cấu hình scheduler bên ngoài cho inbox mỗi phút và reconciliation mỗi 15 phút. Route/worker đã có nhưng lịch gọi thuộc Phase 8.
5. Chưa có shadow pilot. Auto-approval tuyệt đối không được bật trước contract test + shadow gate.

Do đó trạng thái chính xác là: **Phase 4 code-complete và local CI green; production acceptance còn blocked bởi external/database gates đã liệt kê.**

## 6. Trình tự an toàn khi tiếp tục

1. Snapshot/backup test database và clone legacy representative.
2. Giữ mọi payment flag off, chạy `prisma migrate deploy` trên database test.
3. Kiểm tra constraints/triggers bằng DB integration suite, đặc biệt concurrent ingest và allocation uniqueness.
4. Nạp fixture webhook/API-v2; chạy health/process/reconcile routes bằng worker secret test.
5. Xác nhận mọi reason đi đúng review queue và không order nào đổi khi unknown/ambiguous.
6. Chỉ sau khi Phase 4 runtime gates pass mới bắt đầu Phase 5 public snapshot/QR/realtime.

## 7. Workspace ownership cần giữ nguyên

Trước triển khai workspace đã dirty ở role/user UI, public tracking, auth/realtime policy và `Portal`. Các thay đổi đó thuộc người dùng; không reset/overwrite khi tách commit hoặc tiếp tục phase sau. `docs/payments/auto-confirm-payment.md` được giữ làm historical design input.

Không còn code Phase 5–7 dở dang trong bàn giao này.
