# Auto-confirm payment — implementation contract

Contract nền tảng ngày 28/08/2026. Khi có thay đổi sau ngày này, ưu tiên mã nguồn, migration và [hướng dẫn bảo trì](../../agent.md). Cấu hình triển khai theo [deploy-instructions.md](deploy-instructions.md).

## Contract nghiệp vụ

- VND nguyên dương, tối đa 13 chữ số; database dùng `BigInt`, boundary dùng decimal string.
- Điều kiện amount, tài khoản nhận tiền và tạo intent/request phụ thuộc cấu hình thanh toán hiện tại; xem `src/modules/orders/application/commands/createOrder.ts` và migration `20260829100000_allow_order_creation_without_payment_account`. Không áp yêu cầu payment cho mọi đơn khi tính năng đang tắt.
- State matrix Order payment giữ nguyên: mọi trường hợp thiếu/thừa/chia nhiều lần hoặc không xác định chuyển `AWAIT_APPROVAL`; `PAID` terminal.
- Auto path chỉ nhận đúng một inbound transaction khớp amount, destination account, currency, active intent và chưa được allocate.
- Manual path có thể allocate nhiều transaction vào một intent; một transaction không thể có hai active allocations.
- `PAID` và accounting `RECONCILED` độc lập. Mọi quyết định lưu provider reference và audit.
- Evidence là tùy chọn và không bao giờ là căn cứ duy nhất để auto-approve.

## Contract provider

- Provider mặc định là **payOS**. SePay chỉ là adapter dự phòng, không được chạy đồng thời với payOS.
- Đơn mới bắt buộc `Order.orderCode` có dạng `BH` + đúng 5 chữ số (7 ký tự). Bộ đối soát vẫn nhận `PaymentIntent.paymentCode` dạng `BH` + 3–5 chữ số để xử lý mã cũ; không dùng quy tắc tương thích này để tạo đơn mới.
- `PaymentProviderRequest.providerOrderCode` là số duy nhất gửi payOS; không dùng trực tiếp chuỗi `BH...`.
- Tạo/sửa Order không gọi network trong DB transaction. Transaction chỉ tạo `PaymentProviderRequest(PENDING)`; worker provision sau commit.
- QR công khai phải render đúng `qrPayload` payOS trả về. Không tái tạo một QR khác cho payOS.
- Webhook payOS được verify bằng Checksum Key trước khi persist. Sau verify phải durable-persist trước khi xử lý business.
- Correlation payOS ưu tiên `paymentLinkId + providerOrderCode`; description chỉ là consistency check, không phải khóa lookup chính.
- Duplicate webhook/recovery dùng `PAYOS_REFERENCE` và không tạo side effect lần hai.
- Webhook registration probe `VQRIO123` được acknowledge nhưng không ghi thành giao dịch kế toán.
- Provider response phải khớp order code, amount, description, BIN và account allowlist trước khi trạng thái `READY`.
- Khi intent bị supersede/cancel, việc hủy payment link chạy retry bất đồng bộ. Thanh toán vào intent cũ luôn vào manual review.
- Xóa Order thủ công chỉ được phép khi chưa có hoạt động tài chính và mọi provider request liên quan đã được payOS xác nhận `CANCELLED`; sau đó request phải được xóa trước intent.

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

Auto cleanup Storage có chính sách riêng và có thể xóa dữ liệu thanh toán liên quan; xem mục 11 trong [hướng dẫn bảo trì](../../agent.md) trước khi bật.
