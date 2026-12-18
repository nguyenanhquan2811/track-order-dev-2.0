# Cấu hình xác nhận thanh toán

Tài liệu này chỉ mô tả các bước cần thiết để bật xác nhận thanh toán bằng **payOS**. SePay là phương án thay thế và không chạy đồng thời với payOS.

## 1. Chuẩn bị

1. Deploy toàn bộ migration:

```bash
npm ci
npm run db:validate
npm run db:deploy
```

2. Bảo đảm production có:

- `APP_URL` và `AUTH_URL` dùng đúng domain HTTPS;
- kết nối PostgreSQL/Supabase hoạt động;
- `SUPABASE_SERVICE_ROLE_KEY` chỉ tồn tại ở server;
- một secret riêng cho payment worker, tối thiểu 32 byte:

```bash
openssl rand -hex 32
```

## 2. Cấu hình payOS

Trên payOS:

1. Liên kết tài khoản ngân hàng nhận tiền.
2. Tạo payment channel riêng cho production.
3. Lưu `Client ID`, `API Key` và `Checksum Key` vào secret store của môi trường deploy.

Khai báo:

```dotenv
PAYMENT_PROVIDER="payos"

PAYOS_CLIENT_ID="..."
PAYOS_API_KEY="..."
PAYOS_CHECKSUM_KEY="..."

# 0–999999; dùng prefix khác nhau giữa production và staging.
PAYOS_ORDER_CODE_PREFIX="101"

PAYOS_RETURN_URL="https://orders.example.com/"
PAYOS_CANCEL_URL="https://orders.example.com/"

PAYMENT_WORKER_SECRET="..."
```

Không thay `PAYOS_ORDER_CODE_PREFIX` sau khi đã phát hành payment request. Mọi thay đổi env phải được redeploy hoặc restart ứng dụng.

## 3. Khởi động với cấu hình an toàn

Lần deploy đầu tiên dùng:

```dotenv
PAYMENT_FEATURE_ENABLED="false"
PAYMENT_PROVIDER_REQUESTS_ENABLED="false"
PAYMENT_WEBHOOK_INGEST_ENABLED="false"
PAYMENT_AUTO_APPROVAL_ENABLED="false"
PAYMENT_SHADOW_MODE="true"

PAYMENT_PUBLIC_QR_ENABLED="false"
PAYMENT_PUBLIC_REALTIME_ENABLED="false"
PAYMENT_EVIDENCE_ENABLED="false"
```

Ý nghĩa các flag:

| Flag | Tác dụng |
|---|---|
| `PAYMENT_FEATURE_ENABLED` | Công tắc tổng của payment |
| `PAYMENT_PROVIDER_REQUESTS_ENABLED` | Cho phép tạo/hủy payment link payOS |
| `PAYMENT_WEBHOOK_INGEST_ENABLED` | Cho phép nhận webhook giao dịch |
| `PAYMENT_AUTO_APPROVAL_ENABLED` | Cho phép matcher tự xác nhận ở tầng env |
| `PAYMENT_SHADOW_MODE` | `true`: chỉ đưa giao dịch khớp sang chờ duyệt |
| `PAYMENT_PUBLIC_QR_ENABLED` | Hiện QR trên trang tracking công khai |

Auto-confirm chỉ hoạt động khi đồng thời thỏa:

```text
PAYMENT_FEATURE_ENABLED=true
PAYMENT_WEBHOOK_INGEST_ENABLED=true
PAYMENT_AUTO_APPROVAL_ENABLED=true
PaymentSettings.autoApprovalEnabled=true
PAYMENT_SHADOW_MODE=false
```

Nếu auto bị tắt hoặc shadow đang bật, giao dịch khớp chính xác sẽ chuyển đơn sang `AWAIT_APPROVAL`; hệ thống chưa tạo allocation và chưa chuyển đơn sang `PAID`.

## 4. Cấu hình trong ứng dụng

Đăng nhập bằng tài khoản có quyền sửa payment settings và mở:

```text
/settings/payments
```

Thực hiện:

1. Thêm tài khoản ngân hàng với đúng BIN, số tài khoản và tên chủ tài khoản như trên payOS.
2. Đặt tài khoản này làm mặc định.
3. Giữ **Cho phép tạo đơn khi chưa cấu hình tài khoản thanh toán** ở trạng thái tắt.
4. Giữ **Tự động xác nhận** ở trạng thái tắt trong lần chạy đầu.
5. Đặt ngưỡng auto-confirm thấp cho giai đoạn pilot.

## 5. Cấu hình worker

Tạo các job HTTP sau bằng Supabase Cron hoặc scheduler tương đương:

Với Supabase Free, chạy file `docs/payments/supabase-payment-cron.sql`. File đã đặt lệch phút giữa các job để giảm tải và tránh chạy đồng thời.

| Lịch | Method và endpoint |
|---|---|
| Mỗi 3 phút | `POST /api/internal/payments/provision` |
| Mỗi 3 phút | `POST /api/internal/payments/process` |
| Mỗi 15 phút | `POST /api/internal/payments/reconcile` |
| Hằng ngày | `POST /api/internal/payments/retention` |

Mỗi request gửi body `{}` và header:

```http
Content-Type: application/json
Authorization: Bearer <PAYMENT_WORKER_SECRET>
```

Kiểm tra endpoint trước khi bật payment:

```bash
curl --fail-with-body \
  -H 'Authorization: Bearer REPLACE_WITH_PAYMENT_WORKER_SECRET' \
  https://orders.example.com/api/internal/payments/health
```

Sau khi bật worker, health phải trả `healthy=true` và các job không có backlog bất thường.

## 6. Đăng ký webhook payOS

Trước khi đăng ký webhook, bật ingest nhưng giữ auto-confirm tắt:

```dotenv
PAYMENT_FEATURE_ENABLED="true"
PAYMENT_PROVIDER_REQUESTS_ENABLED="true"
PAYMENT_WEBHOOK_INGEST_ENABLED="true"
PAYMENT_AUTO_APPROVAL_ENABLED="false"
PAYMENT_SHADOW_MODE="true"
```

> Đăng ký URL ở `https://payos.vn/` trong mục Payment Channel -> bấm vào kênh thanh toán -> cài đặt -> chỉnh sửa thông tin -> Webhook Url:  

```bash
https://orders.example.com/api/webhooks/payments/payos
```

Endpoint này không cần user session nhưng bắt buộc payload có chữ ký payOS hợp lệ.Probe đăng ký webhook phải trả HTTP 2xx.

Kết quả khác 2xx:

- `401` kèm lỗi payment: kiểm tra `PAYOS_CHECKSUM_KEY`;
- `401` kèm lỗi phiên đăng nhập: kiểm tra version deploy và API route classification;
- `421`: kiểm tra domain, `APP_URL` và proxy headers;
- `503`: kiểm tra provider, master flag và webhook flag.

## 7. Kiểm thử trước khi bật tự động

### Ingest-only

Giữ env auto tắt và setting auto trong DB tắt. Tạo một đơn mới rồi thanh toán đúng số tiền với nội dung `BH...`.

Kỳ vọng:

- chỉ có một `BankTransaction`;
- review reason là `AUTO_APPROVAL_DISABLED`;
- đơn chuyển sang `AWAIT_APPROVAL`;
- chưa có allocation và đơn chưa `PAID`;
- có thể duyệt hoặc từ chối tại trang chi tiết đơn.

### Shadow

Bật env auto và setting auto trong `/settings/payments`, nhưng giữ:

```dotenv
PAYMENT_AUTO_APPROVAL_ENABLED="true"
PAYMENT_SHADOW_MODE="true"
```

Dùng một đơn và giao dịch mới. Kỳ vọng review reason là `SHADOW_MODE`, đơn ở `AWAIT_APPROVAL` và chưa `PAID`.

Gửi lại cùng webhook không được tạo transaction hoặc allocation thứ hai.

## 8. Bật auto-confirm

Chỉ bật sau khi webhook, worker, tài khoản nhận tiền và hai bước pilot đều đúng.

1. Bật **Tự động xác nhận** tại `/settings/payments`.
2. Giữ `PAYMENT_AUTO_APPROVAL_ENABLED=true`.
3. Đổi và redeploy:

```dotenv
PAYMENT_SHADOW_MODE="false"
```

Giao dịch mới chỉ được tự xác nhận khi khớp duy nhất một intent, đúng tài khoản, đúng mã `BH...`, đúng số tiền, không vượt ngưỡng và chưa từng được phân bổ.

Kỳ vọng sau khi thanh toán:

- `PaymentIntent.status=PAID`;
- `Order.paymentStatus=PAID`;
- có đúng một `PaymentAllocation`;
- `BankTransaction.status=AUTO_APPROVED`;
- có status log, audit event và notification.

## 9. Duyệt thủ công

Với giao dịch ở `AWAIT_APPROVAL`:

1. Mở `/orders/{id}` bằng tài khoản có `payment:approve`.
2. Kiểm tra giao dịch hoặc ảnh xác nhận.
3. Chọn **Xác nhận đã thanh toán** hoặc **Từ chối**.
4. Nhập ghi chú nếu số tiền lệch hoặc chỉ duyệt dựa trên ảnh.

Giao dịch thiếu/sai mã đơn được xử lý tại `/payments/review`: liên kết với đúng mã `BH...`, sau đó mở đơn để duyệt.

## 10. Tính năng tùy chọn

Realtime công khai:

```dotenv
PAYMENT_PUBLIC_REALTIME_ENABLED="true"
SUPABASE_JWT_SECRET="..."
CHANNEL_SECRET="..."
```

Ảnh xác nhận:

```dotenv
PAYMENT_EVIDENCE_ENABLED="true"
PAYMENT_EVIDENCE_BUCKET="payment-evidence"
```

Bucket evidence phải là private, giới hạn 5 MB và chỉ nhận JPEG, PNG, WebP, HEIC hoặc HEIF. Đồng thời bật evidence trong `/settings/payments`.

## 11. SePay thay thế

Không bật SePay cùng lúc với payOS. Khi dùng SePay:

```dotenv
PAYMENT_PROVIDER="sepay"
SEPAY_WEBHOOK_SECRET="..."
SEPAY_API_TOKEN="..."
VIETQR_TEMPLATE_ID="compact2"

PAYMENT_PROVIDER_REQUESTS_ENABLED="false"
PAYMENT_WEBHOOK_INGEST_ENABLED="true"
```

Webhook:

```text
POST https://orders.example.com/api/webhooks/payments/sepay
X-SePay-Signature: sha256=<HMAC-SHA256>
X-SePay-Timestamp: <Unix seconds>
```

Chữ ký được tính từ `<timestamp>.<raw_body>`; timestamp chỉ hợp lệ trong khoảng ±5 phút. Với SePay không cần job `/provision`, nhưng vẫn cần `/process`, `/reconcile` và `/retention`.

## 12. Tắt khẩn cấp

Nếu nghi ngờ xác nhận sai:

1. Đặt `PAYMENT_AUTO_APPROVAL_ENABLED=false` và redeploy.
2. Nếu cần, tắt thêm `PAYMENT_WEBHOOK_INGEST_ENABLED`.
3. Không xóa `BankTransaction`, `PaymentAllocation` hoặc `PaymentAuditEvent`.
4. Kiểm tra review queue và các giao dịch vừa được tự xác nhận.

## 13. Checklist production

- [ ] `npm run ci` thành công.
- [ ] Migration đã deploy.
- [ ] Tài khoản nhận tiền mặc định khớp payOS.
- [ ] Worker health tốt và scheduler nhận HTTP 200.
- [ ] Webhook hợp lệ trả 2xx; chữ ký sai bị từ chối.
- [ ] Webhook lặp không tạo side effect thứ hai.
- [ ] Ingest-only và shadow đều chuyển đơn sang `AWAIT_APPROVAL`.
- [ ] Duyệt và từ chối thủ công hoạt động.
- [ ] Giao dịch exact-match mới chỉ chuyển `PAID` sau khi tắt shadow.
- [ ] Đã thử kill switch.
