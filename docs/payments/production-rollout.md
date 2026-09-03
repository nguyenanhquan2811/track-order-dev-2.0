# Thanh toán chuyển khoản payOS — trạng thái và runbook production

Ngày cập nhật: 2026-08-28. Contract bắt buộc nằm tại `implementation-contract.md`.

## 1. Trạng thái source

Đã triển khai ở mức source code:

- amount và PaymentIntent lifecycle trong create/edit/order payment transitions;
- `PaymentProviderRequest` bất đồng bộ, retry-safe, cancel khi supersede/cancel;
- payOS SDK adapter cho create/get/cancel và signed webhook;
- durable webhook inbox, canonical ledger, direct provider correlation, exact matcher và shadow mode;
- QR payload payOS trên public tracking, trạng thái `PREPARING_QR`/`QR_ERROR`, realtime và polling fallback;
- evidence private upload, manual approval, reconciliation workbench, audit và retention;
- SePay adapter được giữ làm fallback nhưng runtime chỉ cho phép một provider hoạt động;
- cron process, provision, recovery và retention.

Mọi feature flag vẫn fail-closed. Source code hoàn chỉnh không đồng nghĩa đã được phép bật production.

Không chạy deploy migration trước khi hoàn tất Gate A. Nếu database đã có bản ghi failed cho `20260828190000_payos_payment_requests`, xử lý theo mục P3009 bên dưới trước khi deploy lại.
i
## 2. Cấu hình bắt buộc

```text
PAYMENT_PROVIDER=payos
PAYMENT_FEATURE_ENABLED=false
PAYMENT_PROVIDER_REQUESTS_ENABLED=false
PAYMENT_WEBHOOK_INGEST_ENABLED=false
PAYMENT_AUTO_APPROVAL_ENABLED=false
PAYMENT_SHADOW_MODE=true
PAYMENT_PUBLIC_QR_ENABLED=false
PAYMENT_PUBLIC_REALTIME_ENABLED=false
PAYMENT_EVIDENCE_ENABLED=false

PAYOS_CLIENT_ID=
PAYOS_API_KEY=
PAYOS_CHECKSUM_KEY=
PAYOS_ORDER_CODE_PREFIX=0
PAYOS_RETURN_URL=https://production-domain/
PAYOS_CANCEL_URL=https://production-domain/

PAYMENT_WORKER_SECRET=
CRON_SECRET=
PAYMENT_EVIDENCE_BUCKET=payment-evidence
```

`PAYOS_ORDER_CODE_PREFIX` phải riêng cho mỗi environment nếu cùng dùng một payment channel. Khuyến nghị dùng channel riêng cho production và staging.

## 3. Scheduler

| Route | Nhịp | Mục đích |
|---|---:|---|
| `/api/internal/payments/process` | mỗi phút | xử lý/retry webhook inbox |
| `/api/internal/payments/provision` | mỗi phút | create/cancel payment request payOS |
| `/api/internal/payments/reconcile` | 15 phút | recovery các payment request bị lỡ webhook |
| `/api/internal/payments/retention` | hằng ngày | purge raw/evidence theo retention |

Tất cả internal route dùng Bearer `CRON_SECRET` hoặc `PAYMENT_WORKER_SECRET`; không đưa secret vào query string.

## 4. Rollout gates 

### Gate A — migration test

1. Backup và clone dữ liệu legacy đại diện.
2. Giữ mọi flag tắt, chạy `prisma migrate deploy` trên DB test.
3. Xác nhận bốn migration payment được apply đúng thứ tự:
   - `20260828120000_auto_confirm_payment_foundations`;
   - `20260828160000_public_payment_realtime`;
   - `20260828190000_payos_payment_requests`;
   - `20260828190100_payos_payment_request_schema`.
4. Kiểm tra unique provider order code/payment link, active intent/allocation và audit triggers.
5. Chạy concurrent DB tests: hai worker provision, duplicate webhook, webhook tới trước create response và hai quyết định payment đồng thời.

### Xử lý P3009 của migration `190000`
s 
Không dùng `migrate resolve` trước khi kiểm tra trạng thái thật của database. Đối chiếu `_prisma_migrations` và bốn enum value mà migration `190000` thêm:

- Nếu cả bốn enum value đã tồn tại và migration không còn side effect nào khác cần chạy, đánh dấu `20260828190000_payos_payment_requests` là `--applied`, rồi chạy deploy để migration `190100` tạo table/index/default/FK.
- Nếu enum chưa được thêm, hoặc toàn bộ thay đổi đã rollback, đánh dấu migration là `--rolled-back`, rồi chạy deploy lại từ `190000`.
- Nếu chỉ một phần enum tồn tại, migration hiện dùng `ADD VALUE IF NOT EXISTS` nên có thể đánh dấu `--rolled-back` và chạy lại, nhưng phải lưu snapshot kiểm tra và thử trước trên database clone.

Sau resolve, xác nhận không còn migration failed, checksum/schema đúng source hiện tại và tuyệt đối không sửa trực tiếp bản ghi `_prisma_migrations`.

### Gate B — payOS channel

1. Xác thực tổ chức và liên kết tài khoản công ty trên payOS.
2. Tạo payment channel riêng, lấy Client ID/API Key/Checksum Key.
3. Tài khoản cấu hình trong `/settings/payments` phải đúng BIN/account trả về từ channel.
4. Đăng ký `/api/webhooks/payments/payos`; probe `VQRIO123` phải trả 2xx nhưng không sinh BankTransaction.
5. Thử invalid signature, body mutation, duplicate delivery và provider/account mismatch.

### Gate C — deploy tối

1. Deploy migration/code với mọi flag off.
2. Kiểm tra permission `/settings/payments`, `/payments/review` và health endpoint.
3. Xác nhận cron auth và không có secret/raw payload trong log hoặc browser.
4. Bật `PAYMENT_FEATURE_ENABLED` và `PAYMENT_PROVIDER_REQUESTS_ENABLED`; giữ QR/webhook/auto-approval tắt.
5. Tạo Order test: request phải đi `PENDING → READY`, QR chưa public.

### Gate D — public QR và evidence

1. Bật `PAYMENT_PUBLIC_QR_ENABLED` cho pilot.
2. QR phải chứa đúng account, amount và `BH...` theo response payOS.
3. Sửa amount phải supersede intent, enqueue cancel link cũ và tạo request mới.
4. Bật evidence/realtime lần lượt; token cũ không tự có payment scopes.
5. Polling/realtime phải dừng ở `PAID`, `CASH`, `CANCELLED`; evidence delay tính từ provider `readyAt`.

### Gate E — signed webhook shadow pilot

1. Bật `PAYMENT_WEBHOOK_INGEST_ENABLED=true`.
2. Giữ `PAYMENT_SHADOW_MODE=true`, environment/DB auto-approval tắt.
3. Chuyển khoản thật số tiền nhỏ qua QR; xác nhận `paymentLinkId`, numeric order code, reference và destination snapshot được lưu.
4. So sánh webhook với GET payment request recovery và sao kê ngân hàng.
5. Duplicate webhook/recovery phải chỉ tạo một canonical BankTransaction.
6. Under/over/split/old-link/mismatch chỉ vào review, không `PAID`.

### Gate F — auto-confirm có giới hạn

1. Xử lý hết failed inbox/provider request và review bất thường.
2. Đặt DB max amount thấp, bật DB auto-approval.
3. Chuyển shadow off, sau đó bật `PAYMENT_AUTO_APPROVAL_ENABLED=true`.
4. Theo dõi PAID/allocation/notification/public signal/accounting reconciliation liên tục.
5. Chỉ tăng limit sau khi pilot không có false positive.

## 5. Rollback

- Nghi xác nhận sai: tắt ngay `PAYMENT_AUTO_APPROVAL_ENABLED`; không xóa ledger/audit.
- payOS create/cancel lỗi: tắt `PAYMENT_PROVIDER_REQUESTS_ENABLED`; QR READY hiện có vẫn đọc được, request mới dừng provisioning.
- Webhook bất thường: tắt `PAYMENT_WEBHOOK_INGEST_ENABLED`; recovery/ledger không bị xóa.
- QR/account sai: tắt `PAYMENT_PUBLIC_QR_ENABLED`; sửa channel/account allowlist trước khi phát hành intent mới.
- Realtime lỗi: tắt `PAYMENT_PUBLIC_REALTIME_ENABLED`; polling vẫn là fallback.
- Evidence lỗi: tắt `PAYMENT_EVIDENCE_ENABLED`; provider ingest độc lập.
- Không chuyển sang SePay trong lúc payOS còn bật. Provider switch cần drain webhook/worker và kiểm tra cross-source duplicate trước.

## 6. Production Definition of Done

- Gate A–F có bằng chứng trên môi trường tương ứng.
- Migration chạy thành công trên DB rỗng và clone legacy.
- Capture payload payOS thật và response create/get/cancel đã xác nhận với contract.
- Không false positive trong shadow pilot.
- Duplicate/replay/webhook-before-response/concurrency tests đạt.
- QR public dùng payload payOS và không leak provider/internal accounting fields.
- Recovery phát hiện missed webhook trong SLA 30 phút.
- 100% auto/manual approvals có transaction/evidence reference và immutable audit.
- Retention purge đúng raw/object nhưng giữ normalized ledger/audit.
- Rollback flags đã được diễn tập.

Tại thời điểm viết tài liệu, full local CI đã đạt: lint, boundary/cycle trên 332 source files, typecheck, Prisma validate, 74 test files/294 tests và Next.js production build. Production acceptance vẫn cần DB migration test, payOS channel thật và shadow pilot.
