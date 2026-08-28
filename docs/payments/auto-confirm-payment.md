# Đặc tả triển khai xác nhận thanh toán chuyển khoản tự động

> **Lưu ý 2026-08-28:** Đây là bản design SePay lịch sử. Contract payOS-first có hiệu lực nằm tại
> `docs/payments/implementation-contract.md`; rollout mới nhất nằm tại `docs/payments/production-rollout.md`.
> Khi có mâu thuẫn (ví dụ `QR_UNAVAILABLE`, intent expiry, fuzzy normalization,
> một provider ID duy nhất, hoặc tự chuyển Order khi transaction chưa rõ), contract mới luôn ưu tiên.

> Tên tính năng: Auto-confirm bank transfer payment  
> Ngày chốt: 2026-08-27  
> Trạng thái: **Đã chốt thiết kế, nghiệp vụ và UX; sẵn sàng chia task triển khai**  
> Phạm vi: Track Order Status App, Next.js App Router, Prisma/PostgreSQL, Supabase Realtime/Storage, Vercel  
> Nhà cung cấp MVP: **SePay bank feed + VietQR encoder**

## 1. Kết luận kiến trúc

Tính năng bổ sung số tiền cần thanh toán vào đơn hàng, tạo một yêu cầu thanh toán và hiển thị QR trên trang tracking công khai. Khi tài khoản công ty nhận được tiền, SePay gửi webhook về hệ thống. Hệ thống lưu giao dịch ngân hàng trước, sau đó đối chiếu tài khoản nhận, mã đơn, số tiền và trạng thái yêu cầu thanh toán để quyết định:

- Khớp tuyệt đối và trong ngưỡng auto-approval: tự động chuyển đơn sang `PAID`.
- Không khớp tuyệt đối, quá ngưỡng, hết hạn hoặc có dấu hiệu không rõ ràng: chuyển `AWAIT_APPROVAL` để kế toán xử lý.
- Khách có thể tải ảnh biên lai và ghi chú tại trang PublicTrackingPage nếu chưa được xác nhận sau một khoảng chờ. Ảnh chỉ là bằng chứng bổ sung, không phải căn cứ duy nhất để tự động `PAID`.
- `PAID` và “đã được kế toán đối soát” là hai khái niệm độc lập. Giao dịch auto-match có thể là `PAID` nhưng vẫn `UNRECONCILED` cho tới khi kế toán double-check.

Luồng tổng quát:

```text
Tạo/sửa đơn + số tiền
        ↓
PaymentIntent + VietQR
        ↓
PublicTrackingPage hiển thị QR
        ↓
Khách chuyển khoản
        ↓
SePay webhook → WebhookInbox/BankTransaction
        ↓
Matcher kiểm tra account + orderCode + amount + intent + transaction uniqueness
        ↓
 ┌──────────────────────────┴───────────────────────────┐
 │                                                      │
Khớp tuyệt đối                                      Bất thường
 │                                                      │
PAID + UNRECONCILED                               AWAIT_APPROVAL
 │                                                      │
Public realtime thành công                  Kế toán xem transaction/evidence
 │                                                      │
Kế toán RECONCILED                              Approve/Reject thủ công
```

## 2. Mục tiêu

### 2.1. Mục tiêu nghiệp vụ

- Giảm thao tác kiểm tra tài khoản ngân hàng thủ công sau khi khách chuyển khoản.
- Không xác nhận nhầm đơn hoặc sử dụng một giao dịch cho nhiều đơn.
- Lưu mã giao dịch ngân hàng, nội dung gốc, raw payload và ảnh biên lai để đối soát.
- Giữ luồng kế toán thủ công cho mọi trường hợp không khớp tuyệt đối.
- Mọi thay đổi trạng thái thanh toán, quyết định kế toán và thay đổi số tiền đều có audit trail.

### 2.2. Mục tiêu UX

- Người tạo đơn nhập số tiền ngay trong luồng tạo hoặc sửa thông tin cơ bản.
- Khách dùng duy nhất link tracking hiện có để xem QR và trạng thái thanh toán.
- Khách nhận phản hồi thanh toán thành công gần realtime, không phải gửi ảnh trong trường hợp bình thường.
- Khi hệ thống chưa nhận diện được, khách có đường fallback rõ ràng để gửi ảnh và ghi chú.
- Người tạo đơn, kế toán và admin nhận notification đúng theo quyền và xem toàn bộ nghiệp vụ tại trang chi tiết đơn.

### 2.3. Ngoài phạm vi MVP

- Tự động hoàn tiền.
- Tự động cộng nhiều giao dịch thanh toán thiếu thành một khoản đủ.
- Thanh toán thiếu/thừa với tolerance.
- Đa tiền tệ; MVP chỉ hỗ trợ VND nguyên.
- OCR ảnh biên lai.
- Chọn SePay/payOS tùy ý ở UI người dùng.
- Failover tự động giữa nhiều bank-feed provider.
- Virtual Account riêng cho mỗi đơn; schema phải không chặn mở rộng sau này.

## 3. Các quyết định đã chốt

| Chủ đề | Quyết định |
|---|---|
| Số tiền | Thêm vào `Order`, bắt buộc với đơn dùng QR chuyển khoản |
| Kiểu tiền | VND integer bằng `BigInt`; không dùng `Float` |
| Nội dung chuyển khoản | Dùng `orderCode`, hiện có định dạng `BH` + chữ số |
| QR | VietQR chứa tài khoản công ty, số tiền và `orderCode` |
| Bank feed MVP | SePay webhook + API reconciliation |
| Provider config | Cấu hình hạ tầng phía server, không phải custom của từng user |
| Tài khoản nhận | Admin cấu hình tài khoản công ty; schema hỗ trợ nhiều tài khoản, MVP dùng một tài khoản default |
| Thiếu/thừa/chia nhiều lần | Không auto-approve; chuyển `AWAIT_APPROVAL` |
| Ảnh biên lai | Option; bằng chứng bổ sung, không tự xác nhận `PAID` |
| Ngưỡng auto-approval | Cấu hình được; mặc định ban đầu 50.000.000 VND |
| Giao dịch vượt ngưỡng | Lưu và match vào đơn nhưng chuyển `AWAIT_APPROVAL` |
| Đối soát kế toán | Tách khỏi `Order.paymentStatus`; auto-paid vẫn cần `RECONCILED` sau đó |
| Public realtime | Channel riêng, payload tối thiểu, polling fallback |
| Source of truth | PostgreSQL; realtime chỉ giúp UI cập nhật nhanh |
| Panel nội bộ | Refactor `OrderActionPanel` trước khi gắn payment operations |

## 4. Thuật ngữ và nguồn dữ liệu

### 4.1. Order payment status hiện có

Tiếp tục dùng `PaymentStatus` hiện tại để tránh mở rộng migration không cần thiết trong MVP:

- `NOT_CONFIRMED`: chưa ghi nhận thanh toán.
- `AWAIT_APPROVAL`: có giao dịch hoặc bằng chứng cần kế toán kiểm tra.
- `PAID`: hệ thống hoặc kế toán xác nhận đã nhận đủ tiền.
- `CASH`, `PAY_LATER`, `DEBT`: giữ nguyên nghiệp vụ cũ.

QR chỉ khả dụng khi:

- `totalAmount > 0`;
- đơn không `CANCELLED`;
- payment status không phải `CASH` hoặc `PAID`;
- có tài khoản công ty active/default;
- có active PaymentIntent.

`PAY_LATER` và `DEBT` có thể giữ PaymentIntent để khách thanh toán sau. Việc hiển thị QR cho hai trạng thái này không làm đổi trạng thái cho đến khi có giao dịch.

### 4.2. PaymentIntent

Là snapshot của một yêu cầu thanh toán cụ thể:

- Số tiền không thay đổi sau khi phát hành.
- Tài khoản nhận không thay đổi sau khi phát hành.
- Một order chỉ có tối đa một intent active.
- Khi số tiền hoặc tài khoản nhận thay đổi, intent cũ bị `SUPERSEDED` và tạo intent mới.

### 4.3. BankTransaction

Là bản ghi giao dịch tiền vào từ provider. Không dùng số dư hiện tại hoặc chênh lệch tổng số dư làm căn cứ xác nhận. Mỗi giao dịch phải có provider ID duy nhất và chỉ được allocate một lần.

### 4.4. PaymentEvidence

Là bằng chứng bổ sung:

- Ảnh khách upload.
- Ảnh nhân viên/kế toán upload.
- Có thể mở rộng thêm document hoặc provider evidence sau MVP.

Ảnh không chứng minh chắc chắn tiền đã vào tài khoản; không được dùng một mình để auto-approve.

### 4.5. Reconciliation

Là bước kế toán double-check giao dịch đã được hệ thống ghi nhận. Không đổi `PAID` về trạng thái khác chỉ vì chưa đối soát.

## 5. Quy tắc số tiền và sửa đơn

### 5.1. Tạo đơn

- `CreateOrderForm` thêm trường “Số tiền cần thanh toán”.
- UI nhập chuỗi đã format hàng nghìn nhưng request gửi VND integer.
- Server validate số nguyên dương và giới hạn an toàn của hệ thống.
- Tạo Order và PaymentIntent theo cơ chế idempotent hiện có.
- Nếu QR generation thất bại, Order vẫn được tạo nhưng PaymentIntent ở trạng thái `QR_UNAVAILABLE`; UI cho phép retry, không tạo duplicate intent.

### 5.2. Sửa thông tin cơ bản

`OrderBasicInforEdit` thêm `totalAmount` vào snapshot, dirty fields, semantic concurrency và expected values.

| Payment state | Cho sửa số tiền | Hành vi |
|---|---:|---|
| `NOT_CONFIRMED` | Có | Update Order, supersede intent cũ, tạo intent/QR mới |
| `PAY_LATER` | Có | Như `NOT_CONFIRMED` |
| `DEBT` | Có | Như `NOT_CONFIRMED` |
| `AWAIT_APPROVAL` | Không | Yêu cầu kế toán reject/reset trước |
| `PAID` | Không | Phải dùng nghiệp vụ điều chỉnh ngoài MVP |
| `CASH` | Có theo quyền cũ | Không tạo QR |
| Order `CANCELLED` | Không | Intent active bị cancel |

Không update amount và gọi provider một cách rời rạc. Application command chịu trách nhiệm đảm bảo intent cũ không còn active khi amount mới được commit.

### 5.3. Giao dịch tới intent cũ

Nếu khách quét QR cũ sau khi amount đã đổi:

- Lưu BankTransaction.
- Không tự gán vào intent mới.
- Match intent cũ với trạng thái `SUPERSEDED`.
- Chuyển order `AWAIT_APPROVAL` nếu order chưa `PAID`.
- Sinh notification `payment.needs_review` với lý do `SUPERSEDED_INTENT`.

## 6. Quy tắc matching và auto-approval

### 6.1. Chuẩn hóa mã thanh toán

- Ưu tiên trường code đã được SePay parse theo cấu trúc mã thanh toán.
- Đồng thời lưu `content` nguyên bản của ngân hàng.
- Normalize để so sánh: trim, uppercase, loại khoảng trắng/ký tự phân cách theo rule xác định; không fuzzy match.
- Mã phải khớp chính xác một Order/PaymentIntent.

### 6.2. Điều kiện auto-approval

Chỉ auto-approve khi toàn bộ điều kiện đúng:

1. Webhook signature hợp lệ và không quá replay window.
2. `transferType = in`.
3. Destination account thuộc account allowlist và đúng account snapshot của intent.
4. Provider transaction ID chưa từng xử lý.
5. Bank transaction chưa từng allocate cho intent khác.
6. Payment code khớp chính xác `orderCode`/payment code của intent.
7. `transferAmount === expectedAmount`.
8. Intent đang active, không expired/cancelled/superseded.
9. Order chưa `PAID`, chưa `CANCELLED`.
10. Amount không vượt `autoApprovalMaxAmount` tại thời điểm matching.

Thực hiện trong một DB transaction có lock/conditional update để hai webhook đồng thời không thể double-confirm.

### 6.3. Các lý do bắt buộc manual review

Enum/application reason code tối thiểu:

- `AMOUNT_UNDERPAID`
- `AMOUNT_OVERPAID`
- `MULTIPLE_TRANSFERS_NOT_SUPPORTED`
- `PAYMENT_CODE_MISSING`
- `PAYMENT_CODE_UNKNOWN`
- `AMBIGUOUS_PAYMENT_CODE`
- `DESTINATION_ACCOUNT_MISMATCH`
- `INTENT_EXPIRED`
- `INTENT_CANCELLED`
- `SUPERSEDED_INTENT`
- `ORDER_CANCELLED`
- `AUTO_APPROVAL_LIMIT_EXCEEDED`
- `TRANSACTION_ALREADY_ALLOCATED`
- `UNVERIFIED_PROVIDER_EVENT`

### 6.4. Không cộng giao dịch

MVP không cộng nhiều giao dịch để đủ tiền. Ví dụ hai giao dịch 40 triệu + 60 triệu cho đơn 100 triệu đều đi `AWAIT_APPROVAL`.

### 6.5. Idempotency

- Unique `(provider, providerTransactionId)`.
- Webhook retry trả 2xx sau khi cùng provider ID đã được persist.
- Processing phải có trạng thái rõ `RECEIVED → PROCESSING → PROCESSED/FAILED`.
- Không dựa riêng vào bank reference vì reference có thể rỗng hoặc khác format giữa ngân hàng.

## 7. UX đã chốt

### 7.1. Người tạo đơn

#### Tại CreateOrderForm

- Thêm trường “Số tiền cần thanh toán”.
- Hiển thị format VND và giá trị bằng chữ không bắt buộc.
- Khi payment status là `CASH`, ẩn thông điệp tạo QR.
- Khi submit thành công, thông báo order đã được tạo và link tracking có thể dùng để gửi khách.

#### Tại OrderBasicInforEdit

- Hiển thị/sửa amount theo ma trận tại mục 5.2.
- Khi sửa amount chưa thanh toán, confirmation dialog nói rõ QR cũ sẽ hết hiệu lực.
- Khi `AWAIT_APPROVAL`/`PAID`, field amount bị khóa và giải thích lý do.

#### Tại OrderBasicInfor

- Hiển thị amount dạng `vi-VN`, currency `VND`.
- Hiển thị payment status và reconciliation badge tách biệt.
- Cho copy/share public tracking link theo permission hiện có.

### 7.2. Khách hàng trên PublicTrackingPage

Thứ tự nội dung:

```text
PublicTrackingPage
├── PublicOrderStatusCard
├── PublicPaymentCard
│   ├── PublicPaymentStatusBanner
│   ├── PaymentAmount
│   ├── VietQrView
│   ├── BankTransferDetails + Copy buttons
│   ├── WaitingForPaymentState
│   ├── PaymentSuccessState
│   └── PaymentEvidenceUploadFallback
└── PublicDeliverySection
```

#### Trạng thái chưa thanh toán

Hiển thị:

- Số tiền cần chuyển.
- QR.
- Tên ngân hàng.
- Tên chủ tài khoản.
- Số tài khoản.
- Nội dung chuyển khoản là `orderCode`.
- Nút copy cho amount/account/content.
- Copy: “Hệ thống sẽ tự động xác nhận sau khi ngân hàng ghi nhận giao dịch.”

#### Public status copy

Không hiển thị enum nội bộ:

| Internal | Public copy |
|---|---|
| `NOT_CONFIRMED` | Chưa ghi nhận thanh toán |
| matcher đang xử lý | Đang xác minh giao dịch |
| `AWAIT_APPROVAL` | Đang kiểm tra thanh toán |
| `PAID` | Thanh toán thành công |
| Intent QR unavailable | Chưa thể tạo mã thanh toán, vui lòng liên hệ người bán |
| Order cancelled | Đơn hàng đã hủy; không thực hiện chuyển khoản |

#### Evidence fallback

- Sau 120 giây kể từ khi PaymentCard được mở mà chưa `PAID`, UI hiện “Đã chuyển khoản nhưng chưa được xác nhận?”.
- Khoảng chờ là UX chống nhiễu, không phải security boundary.
- Khách được upload tối đa 3 ảnh, mỗi ảnh tối đa 5 MB.
- MIME: JPEG, PNG, WebP, HEIC.
- Ghi chú tối đa 1.000 ký tự.
- Sau finalize evidence thành công, order chuyển `AWAIT_APPROVAL` nếu chưa `PAID`.
- Public UI hiển thị “Đã gửi bằng chứng, đang chờ kiểm tra”.
- Không cho upload mới khi order `PAID` hoặc `CANCELLED`; evidence đã lưu vẫn giữ cho kế toán.

#### Webhook đến sau evidence

Nếu webhook đến sau và khớp tuyệt đối:

- Vẫn được auto-approve nếu không vượt ngưỡng và intent hợp lệ.
- Evidence không bị xóa.
- Public UI chuyển sang “Thanh toán thành công”.

### 7.3. Người tạo đơn/kế toán/admin tại Order detail

`PaymentOperations` thay dropdown enum chung bằng action theo intent nghiệp vụ.

#### Người tạo đơn có `payment:update`

- Xem amount và QR hiện tại.
- Xem payment status public/internal.
- Xem evidence do khách gửi nếu có quyền detail tương ứng.
- Gửi thanh toán sang kế toán kiểm tra.
- Retry QR generation.
- Không được tự chọn `PAID` nếu thiếu `payment:approve`.

#### Kế toán/admin có `payment:approve`

- Xem expected amount và received amount.
- Xem provider transaction ID, bank reference, transaction time, destination account, code và content gốc.
- Xem raw payload ở view nâng cao có permission; không hiển thị mặc định.
- Xem evidence và ghi chú khách.
- Approve thủ công.
- Reject/reset về `NOT_CONFIRMED` với note bắt buộc.
- Đánh dấu `RECONCILED`/`DISPUTED`.

#### Đơn đã PAID

- Khóa action sửa amount.
- Hiển thị “Auto confirmed” hoặc “Manually approved”.
- Hiển thị reconciliation state.
- Không cho đổi trạng thái bằng dropdown tùy ý.
- Reopen/reset là nghiệp vụ nhạy cảm, ngoài MVP hoặc chỉ permission đặc biệt và note bắt buộc.

## 8. State model

### 8.1. PaymentIntentStatus

Đề xuất enum:

```text
PENDING
QR_UNAVAILABLE
MATCHED
NEEDS_REVIEW
PAID
SUPERSEDED
EXPIRED
CANCELLED
```

Transition chính:

```text
PENDING → MATCHED → PAID
PENDING → NEEDS_REVIEW → PAID/CANCELLED
PENDING → SUPERSEDED
PENDING → EXPIRED
PENDING → CANCELLED
QR_UNAVAILABLE → PENDING
```

### 8.2. BankTransactionProcessingStatus

```text
RECEIVED
PROCESSING
PROCESSED
FAILED
IGNORED
```

### 8.3. PaymentMatchStatus

```text
AUTO_MATCHED
NEEDS_REVIEW
MANUALLY_MATCHED
REJECTED
```

### 8.4. ReconciliationStatus

```text
UNRECONCILED
RECONCILED
DISPUTED
NOT_APPLICABLE
```

## 9. Data model đề xuất

Tên/field cuối cùng có thể điều chỉnh theo Prisma conventions, nhưng invariant không được thay đổi.

### 9.1. Order

Thêm:

```prisma
totalAmount BigInt?
```

- Nullable để backfill legacy order không phá deployment.
- New order dùng QR bắt buộc amount dương.
- Không lưu QR image trực tiếp trong Order.

### 9.2. CompanyBankAccount

```text
id
bankBin
bankCode
bankName
accountNumber
accountName
accountType: COMPANY
providerAccountId?
isDefault
isActive
createdById
updatedById
createdAt
updatedAt
```

Invariant:

- Chỉ Admin/permission settings được CRUD.
- Tối đa một account default active.
- Deactivate không làm thay đổi PaymentIntent đã phát hành.
- Không hard-delete account từng được intent/transaction tham chiếu.

### 9.3. PaymentSettings

Single-company MVP dùng singleton row:

```text
id
defaultBankAccountId
autoApprovalEnabled
autoApprovalMaxAmount = 50_000_000
allowCustomerEvidenceUpload = true
evidenceUploadDelaySeconds = 120
updatedById
updatedAt
```

Provider API credentials không lưu trong bảng này.

### 9.4. PaymentIntent

```text
id
publicId                    unique random identifier
orderId
provider                    snapshot, e.g. SEPAY
bankAccountId
paymentCode                 snapshot orderCode
expectedAmount              BigInt
currency                    VND
status
qrPayload?
providerPaymentId?
expiresAt?
paidAt?
supersededById?
createdAt
updatedAt
```

Indexes/invariants:

- Index `(orderId, createdAt desc)`.
- Partial unique: một intent active cho mỗi order.
- `paymentCode` được index.
- `expectedAmount > 0`.

### 9.5. WebhookInbox

```text
id
provider
providerEventId
signatureVerified
headersSnapshot Json
rawPayload Json
receivedAt
processingStatus
attemptCount
processedAt?
lastError?
```

Unique `(provider, providerEventId)` nếu provider có stable event ID. Nếu transaction ID là event ID thì vẫn giữ BankTransaction unique riêng.

### 9.6. BankTransaction

```text
id
provider
providerTransactionId
bankReference?
bankCode
destinationAccount
subAccount?
paymentCode?
content
description?
transferType
amount                    BigInt
currency                  VND
transactionAt
rawPayload                Json
webhookInboxId?
createdAt
```

Unique `(provider, providerTransactionId)`.

### 9.7. PaymentMatch

```text
id
paymentIntentId
bankTransactionId
status
reasonCode?
matchedAmount             BigInt
matchRuleVersion
reconciliationStatus
autoApprovedAt?
reviewedById?
reviewedAt?
reviewNote?
reconciledById?
reconciledAt?
createdAt
updatedAt
```

Invariant:

- Một BankTransaction không được match thành công vào nhiều intent.
- Một PaymentIntent không có nhiều successful match trong MVP.
- Manual decision luôn có actor và audit note nếu reject/dispute.

### 9.8. PaymentEvidence

```text
id
paymentIntentId
bankTransactionId?
source                    CUSTOMER | STAFF
filePath
fileHash?
fileSize
mimeType
note?
uploadedById?
trackingTokenId?
createdAt
```

Không dùng `DeliveryPhoto` cho upload mới từ customer. Giữ `PhotoType.CONFIRM_RECEIPT_PAYMENT` cũ để tương thích dữ liệu/luồng hiện tại trong giai đoạn chuyển tiếp; có thể migrate sau.

## 10. Provider boundary

SePay là bank-feed provider; VietQR là QR encoding concern. Không gộp hai trách nhiệm thành một class chung chỉ vì payOS có thể cung cấp cả hai.

```text
QrPaymentEncoder
└── VietQrEncoder.generate({ bankAccount, amount, content })

BankTransactionProvider
└── SePayBankFeedAdapter
    ├── verifyWebhook(rawBody, headers)
    ├── normalizeWebhook(payload)
    └── fetchTransactions(cursor)
```

Provider active ở server config:

```text
PAYMENT_BANK_FEED_PROVIDER=sepay
SEPAY_API_KEY=...
SEPAY_WEBHOOK_SECRET=...
```

Yêu cầu:

- Không đưa credential xuống browser.
- Không cho user thường chọn provider.
- `provider` vẫn được snapshot trong PaymentIntent, WebhookInbox và BankTransaction để audit/routing.
- Adapter trả domain DTO chuẩn; application layer không phụ thuộc payload SePay.
- Dùng versioned matcher rule để audit kết quả sau khi rule thay đổi.

## 11. Cấu trúc module mục tiêu

```text
src/modules/payments/
├── actions.ts                         # thin authenticated action adapters
├── queries.ts                         # thin query adapters
├── domain/
│   ├── types.ts
│   ├── matching.ts                    # pure matching rules
│   ├── paymentIntentStateMachine.ts
│   ├── publicPaymentStatus.ts
│   └── errors.ts
├── application/
│   ├── commands/
│   │   ├── createPaymentIntent.ts
│   │   ├── rotatePaymentIntent.ts
│   │   ├── ingestBankTransaction.ts
│   │   ├── processBankTransaction.ts
│   │   ├── submitPublicPaymentEvidence.ts
│   │   ├── approvePaymentManually.ts
│   │   ├── rejectPaymentReview.ts
│   │   └── reconcilePayment.ts
│   └── queries/
│       ├── getPublicPayment.ts
│       └── getPaymentOperations.ts
├── providers/
│   ├── bankFeedProvider.ts
│   └── sepay/
│       ├── adapter.ts
│       ├── signature.ts
│       └── schema.ts
├── qr/
│   ├── encoder.ts
│   └── vietqr.ts
├── public/
│   ├── authorization.ts
│   ├── upload.ts
│   └── realtime.ts
└── client/
    ├── PaymentOperations.tsx
    ├── PublicPaymentCard.tsx
    └── components/
```

App routes chỉ gọi public adapters của module, tuân theo boundary hiện có.

## 12. API/route handlers

### 12.1. Provider webhook

```text
POST /api/webhooks/payments/sepay
```

Processing contract:

1. Đọc raw request body.
2. Verify HMAC/timestamp trước parse business data.
3. Validate provider payload bằng Zod.
4. Persist WebhookInbox và BankTransaction idempotently.
5. Thử process matching trong bounded execution hoặc đánh dấu inbox cho worker xử lý.
6. Trả 2xx sau khi event đã được durable persist; nếu matching chưa hoàn tất thì worker/cron retry từ inbox.

Không gọi `router.refresh` hay phụ thuộc client trong webhook.

### 12.2. Reconciliation worker

```text
POST /api/internal/payments/reconcile
```

- Bảo vệ bằng secret tương tự push worker.
- Chạy 15–30 phút/lần.
- Dùng provider cursor/since ID để lấy transaction mới.
- Upsert qua cùng `ingestBankTransaction` path với webhook.
- Không tạo một matching implementation riêng cho cron.
- Lưu health/last success/cursor để monitoring.

### 12.3. Public payment snapshot

```text
GET /api/public/payments/[trackingToken]
```

- Rate limit phân tán.
- Hash token và kiểm tra revoked/expiry/scopes.
- Chỉ trả DTO public đã sanitize.
- Không trả bank reference, provider transaction ID, raw payload hoặc reconciliation note.

### 12.4. Public evidence upload

```text
POST /api/public/payments/evidence/upload-url
POST /api/public/payments/evidence/finalize
```

- Xác thực tracking token và scope `payment:evidence:create`.
- Rate limit theo token + IP.
- Reuse validation/signed upload mechanics hiện có nhưng có authorization policy riêng.
- Storage path không dùng user ID vì customer anonymous; dùng payment public ID + random UUID.
- Finalize phải verify exact path, file metadata, size, MIME và intent eligibility.
- Finalize idempotent.

## 13. Tracking token và public authorization

Tracking link mới được cấp scopes:

```text
order:status
order:delivery
order:photos
payment:view
payment:evidence:create
```

Quy tắc rollout:

- Không tự backfill payment scopes vào token cũ để tránh mở rộng quyền ngoài dự kiến.
- Link cũ tiếp tục tracking order nhưng không hiển thị payment.
- User tạo lại link để cấp payment scopes.
- Revoke tracking token lập tức ngắt public payment view, upload và realtime credential refresh.
- Không cho lookup/upload bằng `orderCode` đơn thuần.

## 14. Realtime và notification

### 14.1. Public realtime

Realtime dashboard hiện là authenticated private channel và không được expose cho khách.

Thiết kế public:

- `PublicPaymentCard` là Client Component.
- Cấp short-lived realtime credential dựa trên tracking token hợp lệ.
- Channel private riêng theo payment public identifier/token-derived identifier.
- Broadcast event `public_payment_update` với payload tối thiểu.
- Sau reconnect hoặc missed event, fetch snapshot từ DB.
- Polling fallback 10–15 giây trong khi unpaid; dừng khi `PAID`, cancelled hoặc page hidden lâu.

Public payload cho phép:

```text
publicPaymentId
publicStatus
updatedAt
paidAt?
evidenceSubmitted
```

Không cho phép:

```text
bankReference
providerTransactionId
raw bank content
account accumulated balance
accounting notes
internal user information
```

### 14.2. Internal realtime

- Tái sử dụng `publishCommittedOrderMutation` để refresh dashboard/order detail sau commit.
- Notification inbox trong DB vẫn là durable source.
- Broadcast lỗi không rollback BankTransaction hoặc Order payment transition.

### 14.3. Notification events

Thêm event codes:

```text
payment.intent.created
payment.intent.rotated
payment.received
payment.auto_confirmed
payment.evidence_submitted
payment.needs_review
payment.manually_approved
payment.rejected
payment.reconciled
payment.disputed
```

Recipient mặc định:

| Event | Order creator | `payment:approve` | Admin/settings |
|---|---:|---:|---:|
| `payment.received` | Có | Có | Theo rule |
| `payment.auto_confirmed` | Có | Có | Theo rule |
| `payment.evidence_submitted` | Có | Có | Theo rule |
| `payment.needs_review` | Có | Có | Theo rule |
| `payment.manually_approved` | Có | Có | Theo rule |
| `payment.reconciled` | Tùy rule | Có | Theo rule |

Không tạo notification khi customer chỉ mở page hoặc QR được render lại.

## 15. Authorization và permissions

Giữ permissions hiện có:

- `payment:view`
- `payment:view:detail`
- `payment:update`
- `payment:approve`

Bổ sung:

```text
payment:transaction:view
payment:reconcile
payment:settings:view
payment:settings:update
```

Policy:

- `payment:view`: xem status/amount theo order visibility.
- `payment:view:detail`: xem evidence và public-safe payment details.
- `payment:transaction:view`: xem provider ID, bank reference, raw content; raw payload có thể cần cùng `payment:approve` hoặc policy nâng cao.
- `payment:update`: tạo/rotate intent trong phạm vi order được phép.
- `payment:approve`: approve/reject manual review.
- `payment:reconcile`: đánh dấu reconciled/disputed.
- `payment:settings:update`: quản lý tài khoản công ty và policy.

Mọi command đọc actor mới từ DB, không tin permission chỉ từ client/JWT.

## 16. Upload evidence và storage

- Bucket private.
- MIME allowlist: JPEG, PNG, WebP, HEIC.
- Max 5 MB/file, max 3 file/submission.
- Max note 1.000 ký tự.
- Signed upload URL ngắn hạn.
- File path random và bound với payment intent.
- Finalize kiểm tra object tồn tại, size/MIME thực và exact prefix.
- Không đưa raw storage path public; dùng signed read URL theo permission/token.
- Không cho customer delete evidence sau submit.
- Staff delete/replace chỉ khi chưa `RECONCILED`, permission phù hợp và có audit log.
- Lưu file hash nếu hạ tầng đọc file/hash phù hợp; không block MVP nếu hash làm tăng đáng kể server bandwidth.

## 17. Refactor OrderActionPanel

`src/app/(dashboard)/orders/[id]/OrderActionPanel.tsx` hiện quản lý điều phối, status, payment, photo, loading, dirty state, conflict và version. Refactor trước khi thêm payment workflow.

Mục tiêu:

```text
OrderActionPanel (composition only)
├── OrderStatusActions
├── DeliveryActions
└── PaymentOperations
    ├── PaymentSummary
    ├── PaymentTransactionDetails
    ├── PaymentEvidenceSection
    ├── ManualPaymentDecision
    └── PaymentReconciliationActions
```

Hoặc page render ba card độc lập. Dùng `OrderMutationContext` nhỏ để chia sẻ:

- monotonic `currentVersion`;
- refresh callback;
- scoped realtime conflict helpers nếu cần.

Mỗi child sở hữu:

- local form state;
- `isSubmitting` riêng;
- feedback riêng;
- permission gating của intent đó;
- expected semantic snapshot tương ứng.

Không để lưu delivery khóa payment actions. Refactor phase này không đổi hành vi trước khi payment feature được thêm.

## 18. Integration points trong code hiện tại

- `prisma/schema.prisma`: thêm payment models/enums/relations/permissions migration.
- `src/app/(dashboard)/orders/create/CreateOrderForm.tsx`: nhập amount.
- `src/modules/orders/schema.ts`: validate amount.
- `src/modules/orders/application/commands/createOrder.ts`: persist amount và khởi tạo intent idempotently.
- `src/shared/components/order/OrderBasicInforEdit.tsx`: sửa amount và rotate intent.
- `src/modules/orders/application/commands/updateBasicInfo.ts`: amount concurrency/invariant.
- `src/shared/components/order/OrderBasicInfor.tsx`: hiển thị amount/reconciliation summary.
- `src/app/track/[token]/page.tsx`: compose `PublicPaymentCard`.
- `src/modules/tracking/application/getPublicOrder.ts`: trả public payment snapshot theo scopes.
- `src/modules/tracking/application/generateTrackingLink.ts`: cấp payment scopes cho token mới.
- `src/app/(dashboard)/orders/[id]/OrderActionPanel.tsx`: refactor composition.
- `src/modules/orders/application/commands/updatePayment.ts`: manual flow; không dùng trực tiếp cho system auto-confirm nếu invariant actor/proof khác.
- `src/modules/orders/application/commands/photo/*`: giữ legacy payment photo, reuse validation mechanics cho module public payment upload.
- `src/modules/notifications/*`: catalog/events/recipient rules.
- `src/modules/realtime/*`: internal refresh và public payment channel riêng.

Lưu ý: tại thời điểm viết tài liệu, workspace đang có thay đổi chưa commit ở `PublicTrackingPage` và realtime. Agent phải đọc diff hiện tại trước khi sửa và không overwrite thay đổi của người dùng.

## 19. Command boundaries

Các use case không được nhập chung thành một action lớn:

- `createOrder` có thể điều phối initial intent nhưng payment persistence nằm trong payment application service.
- `updateOrderBasicInfo` gọi rotate intent khi amount changed; không tự viết trực tiếp nhiều payment tables ở UI adapter.
- `ingestBankTransaction` chỉ persist/normalize idempotently.
- `processBankTransaction` chỉ match và transition atomically.
- `approvePaymentManually` kiểm tra evidence hoặc BankTransaction, permission và state.
- `reconcilePayment` không đổi Order từ `PAID` sang state khác.

Auto-confirm dùng actor hệ thống trong audit snapshot, ví dụ display name “Hệ thống thanh toán”. Không giả mạo user kế toán. Nếu `changedById` nullable thì log để null và lưu actor type/system metadata trong payment audit/event snapshot.

## 20. Manual approval invariant

Thay invariant cũ “phải có ảnh” bằng:

```text
Manual approval requires at least one of:
- a persisted BankTransaction linked to the PaymentIntent; or
- a persisted PaymentEvidence image.
```

Ngoài ra:

- Note bắt buộc nếu amount khác expected, intent hết hạn, order đã đổi amount hoặc code không khớp.
- Approver không được là customer; customer không có internal actor.
- Manual approve vẫn transition từ `AWAIT_APPROVAL → PAID`.
- Auto-confirm có command/system path riêng, không nới lỏng permission của `updatePaymentCommand` cho client.

## 21. Security checklist

- HTTPS bắt buộc.
- Verify HMAC/timestamp trên raw body.
- Reject replay quá window quy định.
- Provider transaction unique/idempotent.
- Destination account allowlist.
- Validate transfer direction, currency, amount và payment code server-side.
- Store raw webhook before business processing.
- Secrets chỉ ở server env/secret store.
- Public token opaque, hash-at-rest, revocable, scoped, rate-limited.
- Public realtime payload sanitized.
- Public upload signed URL, exact-path finalize, MIME/size validation.
- Accountant transaction detail theo permission.
- Không log webhook secret, API key hoặc full credential.
- Raw payload/transaction retention phải được cấu hình và rà soát với chính sách dữ liệu của doanh nghiệp.
- Reconciliation cron bù sự kiện webhook bị mất.

## 22. Observability và vận hành

Metrics tối thiểu:

- Webhook received/signed-invalid/duplicate.
- Webhook-to-persist latency.
- Persist-to-match latency.
- Auto-match count/rate.
- Needs-review count theo reason code.
- Unmatched transactions.
- Reconciliation recovered transactions.
- Public realtime connection/fallback polling rate.
- Evidence upload success/failure.
- Unreconciled paid count/age.

Health:

- Last successful webhook.
- Last successful reconciliation run.
- Reconciliation cursor.
- Oldest unprocessed inbox event.
- Oldest unreconciled paid transaction.

Alert:

- Signature failure spike.
- Webhook không tới trong thời gian bất thường nhưng reconciliation có transaction mới.
- Inbox stuck/failed.
- False-positive được kế toán dispute.
- Unreconciled vượt SLA kế toán.

## 23. Feature flags và rollout

Flags/settings:

```text
PAYMENT_FEATURE_ENABLED
PAYMENT_PUBLIC_QR_ENABLED
PAYMENT_WEBHOOK_INGEST_ENABLED
PAYMENT_SHADOW_MODE
PAYMENT_AUTO_APPROVAL_ENABLED
PAYMENT_PUBLIC_EVIDENCE_ENABLED
```

Thứ tự:

1. Deploy schema expand và code đọc nullable fields.
2. Refactor OrderActionPanel không đổi hành vi.
3. Bật amount + bank settings nội bộ.
4. Bật PaymentIntent + QR public.
5. Bật webhook ingest nhưng shadow mode: chỉ record/match suggestion, chưa auto `PAID`.
6. Bật public realtime/polling.
7. Bật public evidence upload.
8. Pilot giao dịch thật; kiểm tra false-positive, duplicate, missed webhook.
9. Bật auto-approval với ngưỡng 50 triệu.
10. Điều chỉnh ngưỡng theo risk policy sau dữ liệu pilot.

Rollback:

- Tắt auto-approval nhưng tiếp tục ingest webhook.
- Tắt public QR/evidence độc lập.
- Không rollback/xóa BankTransaction đã lưu.
- Schema contract/drop chỉ thực hiện sau khi rollout ổn định; MVP không drop legacy photo fields.

## 24. Migration và dữ liệu cũ

- `Order.totalAmount` nullable ở expand migration.
- Legacy order không amount: không tạo QR, UI hiển thị payment cũ.
- Không backfill amount từ dữ liệu không đáng tin cậy.
- Legacy `CONFIRM_RECEIPT_PAYMENT` tiếp tục đọc trong manual approval view.
- New public customer evidence ghi `PaymentEvidence`.
- Existing tracking token không được thêm payment scope tự động.
- Seed thêm permissions, notification catalog/rules/settings default.
- Migration phải có indexes/unique constraints phục vụ idempotency và active intent.

## 25. Test matrix bắt buộc

### 25.1. Domain unit tests

- Exact code/account/amount active intent → auto-match eligible.
- Under/over payment → needs review.
- Multiple transfers → không aggregate.
- Missing/unknown/ambiguous code.
- Wrong destination account.
- Expired/cancelled/superseded intent.
- Cancelled/already-paid order.
- Above auto-approval limit.
- Duplicate/allocated transaction.
- Normalize payment code không fuzzy match.

### 25.2. Application/DB tests

- Duplicate webhook không tạo duplicate BankTransaction/notification.
- Hai webhook đồng thời không double-transition Order.
- Amount edit atomically supersede old intent và create new intent.
- PAID/AWAIT amount edit bị chặn.
- Auto-confirm persist transaction, match, order log, notification cùng invariant.
- Broadcast failure không rollback transaction/payment state.
- Reconciliation upsert dùng cùng ingest path.
- Manual approval yêu cầu transaction hoặc evidence.
- Reconcile không đổi Order payment status.

### 25.3. Public authorization tests

- Token invalid/revoked/expired/missing scope bị fail closed.
- Link cũ không có payment scope không thấy QR.
- Public snapshot không leak internal transaction fields.
- Upload path không đúng intent bị từ chối.
- MIME/size/count/note limit.
- Upload không được phép khi PAID/CANCELLED.
- Rate limit theo token/IP.
- Realtime token không subscribe được internal channels.

### 25.4. UX/E2E

- Tạo order amount → share link → thấy đúng QR/account/amount/content.
- Sửa amount unpaid → QR/link hiện amount mới; giao dịch QR cũ vào review.
- Exact transfer → public success realtime hoặc polling fallback.
- Evidence fallback hiện sau delay, upload thành công và internal notification tới đúng role.
- Accountant approve/reject/reconcile.
- Dirty form không bị realtime overwrite.
- Refactored panels submit/loading độc lập.

## 26. Acceptance criteria

- Không có false-positive trong pilot.
- Một provider transaction không thể thanh toán hai order.
- Duplicate/replay webhook không tạo side effect lần hai.
- Exact eligible transaction chuyển public UI sang thành công gần realtime.
- Missed webhook được reconciliation phát hiện trong tối đa 30 phút.
- 100% auto/manual approvals có audit source và evidence/transaction reference.
- Public customer không xem được bank transaction detail nội bộ.
- Amount cũ không thể âm thầm dùng cho QR sau khi order amount đổi.
- Under/over/split/late/cancelled đều vào review, không auto `PAID`.
- Kế toán có thể đánh dấu reconciled và truy lại provider transaction ID/bank reference/raw payload theo quyền.
- Quality gate `lint`, boundary, typecheck, Prisma validate, tests và build pass.

## 27. Kế hoạch giao agent

Các work package có dependency rõ để tránh agent sửa chồng file.

### WP0 — Baseline và conflict audit

Owner: lead/integration agent.

- Đọc `git diff`, đặc biệt public tracking/realtime đang dirty.
- Chốt baseline test hiện tại.
- Không format hoặc sửa unrelated files.

Output: danh sách file ownership và baseline CI.

### WP1 — Refactor OrderActionPanel, không đổi hành vi

Owner: UI refactor agent.

- Tách OrderStatusActions, DeliveryActions, legacy PaymentActions.
- Shared monotonic version/context nếu cần.
- Giữ permission, dirty guard, realtime conflict và command payload hiện tại.
- Thêm regression tests phù hợp.

Không phụ thuộc payment schema mới. Merge WP1 trước khi WP5 sửa payment UI.

### WP2 — Payment schema/domain/provider foundations

Owner: backend/domain agent.

- Prisma enums/models/migration.
- Pure matcher/state machines/reason codes.
- BankTransactionProvider interface, SePay schema/signature adapter.
- VietQR encoder interface/implementation.
- Unit tests.

Không sửa `OrderActionPanel` hoặc `PublicTrackingPage`.

### WP3 — Amount + settings + PaymentIntent lifecycle

Owner: order/payment application agent, sau WP2.

- Create/edit amount validation.
- Company bank settings commands/queries/UI.
- Create/rotate/cancel PaymentIntent.
- Order detail amount display.
- Concurrency/audit/idempotency tests.

### WP4 — Webhook ingest/matcher/reconciliation/notifications

Owner: integration agent, sau WP2–WP3.

- SePay webhook route.
- WebhookInbox/BankTransaction ingest.
- Atomic matching/auto-confirm/shadow mode.
- Reconciliation worker và health.
- Notification catalog/events/rules/push.

Không sửa public UI.

### WP5 — Public QR/status/realtime

Owner: public UX/realtime agent, sau WP2–WP3; phải rebase trên dirty public/realtime work.

- Tracking scopes/query DTO.
- PublicPaymentCard + QR UX.
- Public realtime credential/channel/sanitized event.
- Polling fallback.
- Public authorization/security tests.

### WP6 — Public evidence upload

Owner: storage/public auth agent, sau WP2–WP3.

- PaymentEvidence persistence.
- Signed public upload/finalize.
- Note/status transition/notification.
- Internal evidence gallery.
- Rate limit/security tests.

Phối hợp file ownership với WP5 tại PublicPaymentCard; ưu tiên WP6 cung cấp module/API, WP5 compose UI.

### WP7 — PaymentOperations và reconciliation UX

Owner: internal payment UI agent, sau WP1, WP3, WP4, WP6.

- Thay legacy payment dropdown bằng PaymentOperations task UI.
- Transaction detail/evidence/manual decision/reconciliation.
- Permission gating và scoped loading/conflict.

### WP8 — End-to-end hardening và rollout

Owner: lead/QA agent.

- E2E matrix.
- Shadow-mode pilot checklist.
- Metrics/alerts/runbook.
- Feature flag rollout/rollback verification.
- Full CI.

## 28. Definition of done

- [ ] Schema expand migration và seed hoàn chỉnh.
- [ ] Amount create/edit/display và invariants hoàn chỉnh.
- [ ] Admin bank/payment settings hoàn chỉnh.
- [ ] PaymentIntent lifecycle idempotent.
- [ ] VietQR public hiển thị đúng snapshot.
- [ ] SePay webhook HMAC/idempotency hoàn chỉnh.
- [ ] Matcher và manual review reason codes hoàn chỉnh.
- [ ] Auto-confirm và reconciliation tách biệt.
- [ ] Public realtime sanitized + polling fallback.
- [ ] Customer evidence upload scoped/rate-limited.
- [ ] Internal notifications đúng recipient.
- [ ] OrderActionPanel refactor, scoped forms không ảnh hưởng nhau.
- [ ] Accountant transaction/evidence/reconcile UX hoàn chỉnh.
- [ ] Monitoring, cron health và reconciliation cursor.
- [ ] Unit/integration/E2E/security tests pass.
- [ ] Full `npm run ci` pass.
- [ ] Shadow pilot không có false-positive.
- [ ] Rollback flags được kiểm thử.

## 29. Chi phí vận hành tham chiếu

Kiểm tra tại thời điểm nghiên cứu 2026-08-26:

- SePay Free: 50 giao dịch tiền vào/tháng; gói Startup công bố từ 120.000 VND/tháng, volume/overage theo gói thực tế.
- VietQR generation không phải nguồn xác nhận giao dịch; chi phí QR/provider cần xác nhận theo cách tích hợp thương mại cuối cùng.
- Vercel/Supabase có thể chỉ tăng chi phí biên ở volume thấp, nhưng reconciliation cron, realtime connection, storage evidence và DB retention phải được theo dõi.
- Nếu chuyển sang Open API ngân hàng trực tiếp sau này, cần dự trù hợp đồng, static outbound IP/egress proxy, certificate và phí VA/API.

Nguồn tham khảo:

- [SePay pricing](https://sepay.vn/bang-gia.html)
- [SePay webhook integration](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook)
- [SePay webhook security](https://developer.sepay.vn/vi/sepay-webhooks/bao-mat)
- [SePay transaction API](https://developer.sepay.vn/vi/sepay-api/v2/giao-dich/danh-sach)
- [VietQR API](https://vietqr.io/intro/)
- [NAPAS247 VietQR](https://www.napas.com.vn/dich-vu-chuyen-tien-nhanh-napas-247)

## 30. Nguyên tắc không được phá khi triển khai

1. Không tin ảnh biên lai để auto-approve.
2. Không tin client-supplied payment status, amount, account hoặc match result.
3. Không xử lý payment bằng số dư tổng; phải dùng individual BankTransaction.
4. Không dùng một transaction cho nhiều order.
5. Không aggregate partial payments trong MVP.
6. Không expose internal realtime channel/payload cho customer.
7. Không đặt provider credentials trong DB settings người dùng hoặc browser.
8. Không nới lỏng manual `updatePaymentCommand` để webhook giả làm user.
9. Không overwrite dirty workspace hoặc gộp refactor UI với business change thiếu regression test.
10. PostgreSQL là source of truth; realtime, webhook retry và polling đều phải reconcile về DB state.
