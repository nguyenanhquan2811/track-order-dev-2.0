# Track Order Status App

Ứng dụng quản lý và theo dõi trạng thái đơn hàng. Hệ thống hỗ trợ phân quyền theo vai trò, cập nhật quy trình giao hàng/thanh toán, ảnh minh chứng trên Supabase Storage, link tra cứu công khai, thông báo trong ứng dụng, Supabase Realtime và Web Push.

## Công nghệ chính

- Next.js 16 (App Router), React 19 và TypeScript.
- NextAuth/Auth.js với đăng nhập bằng số điện thoại và mật khẩu.
- PostgreSQL trên Supabase, Prisma ORM và Prisma Migrate.
- Supabase Storage cho ảnh đơn hàng và Supabase Realtime cho cập nhật trực tiếp.
- Vitest, ESLint và script kiểm tra ranh giới kiến trúc.

## Yêu cầu

- Node.js 20.9 trở lên và npm.
- Một project Supabase. Database PostgreSQL thuần không đủ cho toàn bộ tính năng vì migration của dự án cấu hình cả `realtime.messages`.
- Một Cloudflare Turnstile site dùng cho đăng nhập/đăng ký.
- OpenSSL để sinh secret.
- Nếu dùng Web Push: một bộ VAPID key.

## Khởi chạy nhanh

### 1. Cài dependencies

```bash
npm ci
```

### 2. Tạo file môi trường

#### 2.1 bắt buộc

```bash
cp .env.example .env
```

Điền tối thiểu các biến sau trong `.env`:

| Biến | Mục đích |
|---|---|
| `DATABASE_URL` | Kết nối Supabase Postgres qua transaction-mode pooler; ứng dụng dùng khi chạy. |
| `DIRECT_URL` | Kết nối session/direct dùng để chạy migration. |
| `NEXT_PUBLIC_SUPABASE_URL` | URL project Supabase. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Anon key cho Supabase client trong trình duyệt. |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key cho Storage và Realtime phía server. Không được đưa xuống client. |
| `SUPABASE_JWT_SECRET` | Legacy JWT secret của Supabase, dùng để cấp token cho private Realtime channel. |
| `APP_URL` | Origin của ứng dụng (không có dấu / cuối).  local là `http://localhost:3000`. |
| `AUTH_URL` | Origin của ứng dụng (không có dấu / cuối). local là `http://localhost:3000`. k cần deploy vercel |
| `AUTH_SECRET` | Secret ký dữ liệu phiên Auth.js. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Site key Cloudflare Turnstile. |
| `TURNSTILE_SECRET_KEY` | Secret key Cloudflare Turnstile. |
| `CHANNEL_SECRET` | Secret HMAC để tạo tên Realtime channel không thể đoán, chống nghe lén Realtime |
| `CRON_SECRET` | Bearer secret cho Supabase Cron gọi maintenance endpoint nội bộ (cleanup database, send notification). |
| `STORAGE_AUTO_CLEANUP_ENABLED` | Kill switch của auto cleanup; luôn để `false` trong lần deploy đầu. |

Sinh các secret local:

```bash
openssl rand -base64 32  # AUTH_SECRET
openssl rand -hex 32     # CHANNEL_SECRET
```

Ở production, có thể khai báo `APP_URL=https://ten-mien-cua-ban` để ghi đè canonical origin. Nếu không có `APP_URL`, ứng dụng lần lượt dùng `AUTH_URL`, `NEXTAUTH_URL`, rồi URL hệ thống do Vercel cung cấp (`VERCEL_PROJECT_PRODUCTION_URL` cho production hoặc `VERCEL_URL` cho preview). Production bắt buộc HTTPS.

#### 2.2 web push - payment (option)
```.env
# ================================== WEB_PUSH ==================================

# --- npx web-push generate-vapid-keys ---
# npx web-push generate-vapid-keys
# trình duyệt dùng khi tạo push subscription
NEXT_PUBLIC_VAPID_PUBLIC_KEY="<publicKey>"
# server dùng để ký request gửi push
VAPID_PRIVATE_KEY="<privateKey>"

# thông tin liên hệ của đơn vị gửi, phải là email còn hoạt động
VAPID_SUBJECT="mailto:email"

# --- Worker secret, bảo vệ API cron nội bộ ---
# giống chính xác với biến PUSH_WORKER_SECRET trên supabase.
# Generate: openssl rand -hex 32
PUSH_WORKER_SECRET="<output openssl>"

# Cấu hình trên Supabase Vault và Cron, xem chi tiết tại web-push-rollout.md
# PUSH_WORKER_SECRET=<chuỗi tạo bằng openssl>
# PUSH_DRAIN_URL=https://domain-production/api/internal/push/drain
# PUSH_CLEANUP_URL=https://domain-production/api/internal/push/cleanup
# PUSH_WORKER_SECRET phải giống chính xác giá trị đã cấu hình trên Vercel.



# ================== Auto-confirm bank transfer (default fail-closed) ==================
# Đặt cùng một giá trị ở môi trường deploy và Supabase Vault:
PAYMENT_WORKER_SECRET=""

PAYMENT_FEATURE_ENABLED="false"
PAYMENT_PROVIDER="payos"
PAYMENT_PROVIDER_REQUESTS_ENABLED="false"
PAYMENT_WEBHOOK_INGEST_ENABLED="false"
PAYMENT_AUTO_APPROVAL_ENABLED="false"
PAYMENT_SHADOW_MODE="true"

# trang tracking
PAYMENT_PUBLIC_QR_ENABLED="false"
PAYMENT_PUBLIC_REALTIME_ENABLED="false"

# anhr xac nhan thanh toán từ khách hàng
PAYMENT_EVIDENCE_ENABLED="false"
PAYMENT_EVIDENCE_BUCKET="payment-evidence"


# ---------------------- PAYOS ----------------------
# Không prefix NEXT_PUBLIC_: các credential này chỉ được dùng ở server.
PAYOS_CLIENT_ID=""
PAYOS_API_KEY=""
PAYOS_CHECKSUM_KEY=""

# Prefix số riêng cho từng môi trường dùng chung một kênh payOS (0-999999).
PAYOS_ORDER_CODE_PREFIX="0"
# link product
PAYOS_RETURN_URL="https://example.com/"
PAYOS_CANCEL_URL="https://example.com/"


# ---------------------- SEPAY ----------------------
# SePay chỉ là adapter dự phòng; không bật đồng thời với payOS.
SEPAY_WEBHOOK_SECRET=""
SEPAY_API_TOKEN=""

# Chỉ dùng khi PAYMENT_PROVIDER=sepay; payOS sử dụng QR payload do provider trả về.
VIETQR_TEMPLATE_ID="compact2"
```

| Biến | mục đích |
| --- | --- |
| NEXT_PUBLIC_VAPID_PUBLIC_KEY | Trình duyệt dùng khi tạo push subscription |
| VAPID_PRIVATE_KEY | Server dùng để ký request gửi push |
| VAPID_SUBJECT | Thông tin liên hệ của đơn vị gửi, phải là email còn hoạt động |
| PUSH_WORKER_SECRET | Bảo vệ API cron nội bộ (cron web push) |
| PAYMENT_WORKER_SECRET | Bảo vệ API cron nội bộ (cron payment) |
| PAYMENT_FEATURE_ENABLED | Tắt/bật thanh toán |
| PAYMENT_PROVIDER | Nhà cung cấp thanh toán |
| PAYMENT_PROVIDER_REQUESTS_ENABLED | Tắt/bật yêu cầu thanh toán |
| PAYMENT_WEBHOOK_INGEST_ENABLED | Tắt/bật webhook thanh toán |
| PAYMENT_AUTO_APPROVAL_ENABLED | Tắt/bật phê duyệt thanh toán |
| PAYMENT_SHADOW_MODE | Tắt/bật chế độ shadow |
| PAYMENT_PUBLIC_QR_ENABLED | Tắt/bật thanh toán QR |
| PAYMENT_PUBLIC_REALTIME_ENABLED | Tắt/bật realtime thanh toán |
| PAYMENT_EVIDENCE_ENABLED | Tắt/bật ảnh xác nhận thanh toán |
| PAYMENT_EVIDENCE_BUCKET | Tên bucket storage ảnh xác nhận thanh toán |
| PAYOS_CLIENT_ID | ID của PayOS |
| PAYOS_API_KEY | API key của PayOS |
| PAYOS_CHECKSUM_KEY | Checksum key của PayOS |
| PAYOS_ORDER_CODE_PREFIX | Prefix số riêng cho từng môi trường |
| PAYOS_RETURN_URL | URL trả về khi thanh toán thành công |
| PAYOS_CANCEL_URL | URL trả về khi thanh toán thất bại |
| SEPAY_WEBHOOK_SECRET | Secret cho webhook của SePay |
| SEPAY_API_TOKEN | API token của SePay |
| VIETQR_TEMPLATE_ID | Template ID cho VietQR |

### 3. Chuẩn bị Supabase Storage

Trong Supabase Dashboard, tạo bucket tên chính xác là `photos` và đặt bucket ở chế độ **private**. Browser chỉ upload qua signed URL do server cấp; không chuyển bucket thành public.

### 4. Áp migration và sinh Prisma Client

Trên database mới hoặc môi trường chỉ cần áp các migration đã có:

```bash
npx prisma migrate deploy
npx prisma generate
```

Migration bao gồm schema nghiệp vụ, bảng notification/push, rate limit và policy Supabase Realtime. Luôn kiểm tra `DATABASE_URL`/`DIRECT_URL` đang trỏ đúng project trước khi chạy.

### 5. Seed dữ liệu nền

Lệnh sau tạo/cập nhật permission, role mặc định, notification rule, lịch nghỉ và cấu hình giờ làm việc; không tạo tài khoản demo:

```bash
npx prisma db seed
```

Để có dữ liệu đăng nhập local, thêm tạm vào `.env`:

```dotenv
SEED_DEMO_DATA=true
SEED_DEMO_PASSWORD="mat-khau-local-it-nhat-12-ky-tu"
```

Sau đó chạy lại:

```bash
npx prisma db seed
```

Các tài khoản demo dùng chung mật khẩu trong `SEED_DEMO_PASSWORD`:

| Vai trò | Số điện thoại |
|---|---|
| Admin | `0987654321` |
| Sales | `0987654322` |
| Điều phối | `0987654323` |
| Giao hàng 1 | `0987654324` |
| Giao hàng 2 | `0987654325` |
| Kế toán | `0987654320` |

Mật khẩu seed phải có ít nhất 12 ký tự và không quá 72 byte UTF-8. Seed bị chặn khi `NODE_ENV=production` hoặc `VERCEL_ENV=production`; không bật dữ liệu demo trên môi trường thật.

### 6. Chạy ứng dụng

```bash
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000). Tài khoản tự đăng ký tại `/register` sẽ ở trạng thái chưa kích hoạt và chưa có role; admin phải kích hoạt/gán role trước khi tài khoản có thể đăng nhập.

## Bật Web Push (tùy chọn)

Sinh VAPID key:

```bash
npx web-push generate-vapid-keys
```

Khai báo:

```dotenv
NEXT_PUBLIC_VAPID_PUBLIC_KEY="..."
VAPID_PRIVATE_KEY="..."
VAPID_SUBJECT="mailto:ops@example.com"
PUSH_WORKER_SECRET="..."
```

`PUSH_WORKER_SECRET` có thể sinh bằng `openssl rand -hex 32`. Trên production, cần cấu hình Supabase Vault/Cron để gọi worker drain và cleanup; xem [web-push-rollout.md](./docs/notification/web-push-rollout.md) và [supabase-web-push-cron.sql](./docs/notification/supabase-web-push-cron.sql).

## Bật quản lý dung lượng và auto cleanup

Dashboard `/settings/storage` hoạt động ngay khi migration được áp dụng. Trong lần deploy đầu, cấu hình trên Vercel:

```dotenv
CRON_SECRET="chuỗi-tạo-bằng-openssl-rand-hex-32"
STORAGE_AUTO_CLEANUP_ENABLED="false"
```

Sau khi deploy endpoint production, gọi thử khi flag vẫn tắt để xác nhận authentication, database và Storage metrics:

```bash
curl -i -X POST \
  -H "Authorization: Bearer $CRON_SECRET" \
  https://YOUR_PRODUCTION_DOMAIN/api/internal/storage/maintenance
```

Response phải là HTTP 200 với `autoCleanupEnabled: false`; không có Order nào bị xóa. Sau đó thay URL và secret trong [storage-management-supabase-cron.sql](./docs/storageManagement/storage-management-supabase-cron.sql), chạy file bằng Supabase SQL Editor và kiểm tra job `storage-maintenance-hourly`.

Chỉ đổi flag `STORAGE_AUTO_CLEANUP_ENABLED="true"` rồi redeploy sau khi đã:

1. Dump logical database và xuất/backup các Storage object cần giữ.
2. Smoke-test dashboard bằng user có quyền `system_setting:view_manage`.
3. Kiểm tra cron gọi endpoint thành công khi flag đang tắt.
4. Thử cleanup có kiểm soát trên staging.

Khi flag `STORAGE_AUTO_CLEANUP_ENABLED="false"`, cron vẫn cập nhật dashboard nhưng tạm dừng cả việc tạo run mới lẫn xử lý tiếp run đang dở.


## Các lệnh thường dùng

| Lệnh | Chức năng |
|---|---|
| `npm run dev` | Chạy development server. |
| `npm run build` | Sinh Prisma Client và build production. |
| `npm run start` | Chạy production server sau khi build. |
| `npm run lint:check` | Chạy ESLint, không chấp nhận warning. |
| `npm run lint:boundaries` | Kiểm tra dependency boundary và import cycle. |
| `npm run typecheck` | Kiểm tra TypeScript, không emit file. |
| `npm run db:validate` | Kiểm tra Prisma schema. |
| `npm test` | Chạy toàn bộ test bằng Vitest. |
| `npm run test:watch` | Chạy test ở watch mode. |
| `npm run ci` | Chạy toàn bộ quality gate, gồm production build. |
| `npm run db:migrate -- --name <ten>` | Tạo migration khi chủ động thay đổi Prisma schema ở môi trường phát triển. |
| `npm run db:deploy` | Áp các migration đã commit, dùng cho database mới/staging/production. |

Trước khi bàn giao hoặc tạo pull request, nên chạy:

```bash
npm run ci
```

## Triển khai production

1. Tạo backup database và review SQL trong `prisma/migrations/`.
2. Cấu hình đầy đủ secret trên nền tảng triển khai; không commit `.env`.
3. Xác nhận bucket `photos` là private và cùng project với các Supabase key.
4. Chạy `npx prisma migrate deploy` trước khi đưa phiên bản ứng dụng mới nhận traffic.
5. Chạy `npm run build`, deploy output Next.js và smoke-test bằng các role thực tế.
6. Nếu bật Web Push, cấu hình Vault/Cron sau khi các internal endpoint đã được deploy.
7. Với storage cleanup, giữ feature flag tắt trong lần deploy đầu và làm theo mục “Bật quản lý dung lượng và auto cleanup”. 

**Lưu ý:** Không dùng `prisma db push` cho production vì lệnh này bỏ qua lịch sử migration của dự án.

## Xử lý lỗi thường gặp

- **Không đăng nhập được:** kiểm tra Turnstile key, tài khoản đã `isActive=true`, đã được gán role và seed đã chạy.
- **Prisma không kết nối:** kiểm tra `DATABASE_URL` dùng pooler phù hợp cho runtime và `DIRECT_URL` dùng kết nối session/direct cho migration.
- **Không upload/xem được ảnh:** kiểm tra bucket private `photos`, Supabase URL, anon key và service-role key thuộc cùng một project.
- **Realtime không hoạt động:** kiểm tra `SUPABASE_JWT_SECRET`, `CHANNEL_SECRET`, anon key và migration policy mới nhất đã được áp.
- **Push không gửi:** kiểm tra đủ VAPID variables, `PUSH_WORKER_SECRET`, cron worker và endpoint health.
- **Tracking link sai domain:** cấu hình `APP_URL`/`AUTH_URL` đúng origin; production phải dùng HTTPS.

Tài liệu kiến trúc và lưu ý bảo trì dành cho người tiếp nhận nằm trong [agent.md](agent.md).
