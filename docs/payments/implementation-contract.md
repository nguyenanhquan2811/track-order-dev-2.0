# Auto-confirm payment — implementation contract

Ngày hiệu lực: 2026-08-28. Đây là contract hiện hành. `auto-confirm-payment.md` và
`phase-4-handover.md` chỉ là tài liệu lịch sử khi có mâu thuẫn.

## Contract nghiệp vụ

- VND nguyên dương, tối đa 13 chữ số; database dùng `BigInt`, boundary dùng decimal string.
- Order mới khác `CASH` bắt buộc có amount, một active `PaymentIntent` và một provider request khi provider là payOS.
- State matrix Order payment giữ nguyên: mọi trường hợp thiếu/thừa/chia nhiều lần hoặc không xác định chuyển `AWAIT_APPROVAL`; `PAID` terminal.
- Auto path chỉ nhận đúng một inbound transaction khớp amount, destination account, currency, active intent và chưa được allocate.
- Manual path có thể allocate nhiều transaction vào một intent; một transaction không thể có hai active allocations.
- `PAID` và accounting `RECONCILED` độc lập. Mọi quyết định lưu provider reference và audit.
- Evidence là tùy chọn và không bao giờ là căn cứ duy nhất để auto-approve.

## Contract provider

- Provider mặc định là **payOS**. SePay chỉ là adapter dự phòng, không được chạy đồng thời với payOS.
- `Order.orderCode`/`PaymentIntent.paymentCode` vẫn là mã nghiệp vụ `BH` + 3–5 chữ số.
- `PaymentProviderRequest.providerOrderCode` là số duy nhất gửi payOS; không dùng trực tiếp chuỗi `BH...`.
- Tạo/sửa Order không gọi network trong DB transaction. Transaction chỉ tạo `PaymentProviderRequest(PENDING)`; worker provision sau commit.
- QR công khai phải render đúng `qrPayload` payOS trả về. Không tái tạo một QR khác cho payOS.
- Webhook payOS được verify bằng Checksum Key trước khi persist. Sau verify phải durable-persist trước khi xử lý business.
- Correlation payOS ưu tiên `paymentLinkId + providerOrderCode`; description chỉ là consistency check, không phải khóa lookup chính.
- Duplicate webhook/recovery dùng `PAYOS_REFERENCE` và không tạo side effect lần hai.
- Webhook registration probe `VQRIO123` được acknowledge nhưng không ghi thành giao dịch kế toán.
- Provider response phải khớp order code, amount, description, BIN và account allowlist trước khi trạng thái `READY`.
- Khi intent bị supersede/cancel, việc hủy payment link chạy retry bất đồng bộ. Thanh toán vào intent cũ luôn vào manual review.
- Hard-delete Order chỉ được phép khi chưa có hoạt động tài chính và mọi provider request liên quan đã được payOS xác nhận `CANCELLED`; sau đó request phải được xóa trước intent.

## Lifecycle provider request

```text
PENDING → PROVISIONING → READY → COMPLETED
              │           └────→ CANCEL_PENDING → CANCELLED
              └────→ RETRY → FAILED
```

- `READY` bắt buộc có `paymentLinkId`, QR payload, checkout URL, destination snapshot và `readyAt`.
- Timeout/retry không được sinh `providerOrderCode` mới.
- `PAYOS_ORDER_CODE_PREFIX` phải khác nhau nếu nhiều environment dùng chung một payment channel.
- Public evidence delay tính từ `readyAt`, không tính từ lúc local intent được tạo.

## Recovery và kế toán

- Webhook là đường chính. Worker recovery poll các payOS request `READY` còn active và đưa transaction qua cùng canonical ingest path.
- Provider recovery không phải accounting reconciliation. Kế toán vẫn đánh dấu `RECONCILED`/`DISPUTED` riêng.
- payOS-first không cung cấp full feed cho giao dịch ngoài payment request. Nếu cần toàn bộ biến động tài khoản, triển khai SePay hoặc import sao kê ở phase riêng với cross-provider deduplication.

## Security và vận hành

- Credential chỉ ở server env/secret store: `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`.
- Public token opaque, hash-at-rest, revocable, scoped và rate-limited.
- Public realtime payload được sanitize; PostgreSQL luôn là source of truth.
- Raw webhook và evidence object purge sau 90 ngày; normalized ledger/audit được giữ.
- Environment flags là kill switch và mặc định off; DB setting không được bật vượt environment.
- Auto-approval chỉ được bật sau migration test, real-payment acceptance và shadow pilot không false positive.

## Runtime flags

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
```

## Baseline sau refactor

Ngày 2026-08-29, local gate đạt 74 test files với 299 tests; payment regression suite đạt 84 tests và Prisma schema hợp lệ. Production acceptance vẫn phải theo `production-rollout.md`, không được suy diễn từ kết quả local này.
