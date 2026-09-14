# Track Order Status App — Hướng dẫn cài đặt và vận hành

**Ngày rà soát tài liệu:** 10/09/2026. **Đối tượng:** người tiếp nhận triển khai và vận hành.

Tài liệu mô tả mã nguồn trong workspace tại thời điểm rà soát. Quy tắc kỹ thuật và bảo trì nằm trong [agent.md](agent.md).

Ứng dụng quản lý và theo dõi đơn hàng: phân quyền nhân viên, điều phối giao hàng, quản lý thanh toán, lưu ảnh minh chứng, chia sẻ link tra cứu công khai và gửi thông báo.

Dự án sử dụng **Next.js 16, React 19, TypeScript, Prisma 6, PostgreSQL/Supabase và Auth.js**. Đăng nhập bằng **số điện thoại + mật khẩu**, có xác minh Cloudflare Turnstile. Tài khoản ứng dụng nằm trong database của dự án, không phải tài khoản Supabase Auth.

## Lộ trình sử dụng tài liệu

- **Cài mới trên máy phát triển:** thực hiện lần lượt mục 1–7.
- **Chạy lại hoặc cập nhật source:** xem mục 8.
- **Triển khai:** xem mục 9; cấu hình tính năng tùy chọn tại mục 10.
- **Chẩn đoán:** xem mục 11–12.
- **Bảo trì:** đọc [hướng dẫn bảo trì](agent.md) và [danh mục tài liệu kỹ thuật](docs/README.md).

## 1. Chuẩn bị trước khi chạy

Bạn cần:

- Node.js **22.x** cho quy trình cài đặt và kiểm tra trong tài liệu này. Riêng Next.js khai báo mức tối thiểu 20.9.0; các công cụ kiểm tra có yêu cầu riêng, vì vậy không dùng mức tối thiểu đó làm chuẩn cho toàn bộ bộ công cụ.
- npm; dự án dùng `package-lock.json` và cài dependencies bằng `npm ci`.
- Một project **Supabase dành riêng cho phát triển**, có Database, Storage và Realtime.
- Một cặp site key/secret key **Cloudflare Turnstile**; có thể dùng bộ key kiểm thử cho local theo mục 3.4.
- OpenSSL để tạo secret, hoặc công cụ tạo chuỗi ngẫu nhiên tương đương.
- Kết nối mạng tới Supabase và Cloudflare khi sử dụng ứng dụng.

**Không thể chạy đầy đủ chỉ với PostgreSQL thuần:** các migration có cấu hình policy trên schema `realtime` của Supabase. Không cần cài PostgreSQL trên máy nếu dùng project Supabase từ xa.

Kiểm tra công cụ trong terminal:

```bash
node --version
npm --version
openssl version
```

Các lệnh bên dưới được chạy tại thư mục chứa `package.json`. Sau khi nhận source, mở terminal tại thư mục gốc dự án. Nếu source nằm trong thư mục `track_order_status_app` ngay dưới thư mục hiện tại:

```bash
cd track_order_status_app
```

Điều chỉnh đường dẫn theo nơi lưu source trên máy người tiếp nhận. Các ví dụ lệnh sử dụng shell macOS/Linux.

## 2. Cài dependencies

```bash
npm ci
```

Lệnh này cài đúng phiên bản theo lockfile và tạo lại `node_modules`. Không cần cài Next.js hay Prisma toàn cục.

## 3. Tạo và điền cấu hình môi trường

### 3.1. Tạo `.env`

Chỉ chạy lệnh sau khi **chưa có `.env`**, tránh ghi đè cấu hình đang dùng:

```bash
cp .env.example .env
```

Mở `.env` trong trình soạn thảo và thay các giá trị mẫu. Không đưa mật khẩu hoặc secret thật vào README hay commit Git.

**Lưu ý với bản source đang có nhiều file môi trường:**

- Dùng `.env` làm cấu hình chung cho lần chạy local và Prisma CLI.
- Next.js có thể đọc `.env.local` và các file theo môi trường, với độ ưu tiên cao hơn `.env`. Kiểm tra các biến trùng tên để tránh ứng dụng và migration dùng hai database khác nhau.
- `prisma.config.ts` nạp `dotenv/config`; không tự nạp `.env.local` theo cơ chế của Next.js.
- Các tên như `.env.product`, `.env.demo-test`, `.env.test-deploy-cli` **không tự được chọn** bởi các script npm hiện tại.
- Biến đã export trong terminal cũng có thể ghi đè giá trị trong file.
- Khởi động lại development server sau khi sửa biến môi trường. Với biến `NEXT_PUBLIC_*`, cần build lại khi triển khai.

### 3.2. Kết nối database

Lấy connection string của **đúng project Supabase**, sau đó điền:

```dotenv
DATABASE_URL="postgresql://postgres.PROJECT_REF:DB_PASSWORD@POOLER_HOST:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://postgres.PROJECT_REF:DB_PASSWORD@POOLER_HOST:5432/postgres"
```

Đây chỉ là mẫu cấu trúc; dùng host, username, port và các tham số kết nối thực tế mà project cung cấp.

- `DATABASE_URL`: kết nối runtime của ứng dụng, thường dùng transaction pooler.
- `DIRECT_URL`: kết nối session pooler hoặc direct để Prisma chạy migration; phải trỏ vào **cùng database** với `DATABASE_URL`.
- Nếu mật khẩu chứa ký tự đặc biệt như `@`, `#`, `/`, hãy URL-encode phần mật khẩu trong connection string.
- Nếu máy không kết nối được direct host qua IPv6, dùng session pooler phù hợp với mạng của bạn.

### 3.3. Supabase Storage và Realtime

```dotenv
NEXT_PUBLIC_SUPABASE_URL="https://PROJECT_REF.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="DIEN_ANON_KEY"
SUPABASE_SERVICE_ROLE_KEY="DIEN_SERVICE_ROLE_KEY"
SUPABASE_JWT_SECRET="DIEN_SUPABASE_LEGACY_JWT_SECRET"
CHANNEL_SECRET="DIEN_CHUOI_NGAU_NHIEN"
```

- URL và toàn bộ key phải thuộc cùng project với database.
- Code trình duyệt hiện đọc `NEXT_PUBLIC_SUPABASE_ANON_KEY`; không tự thay tên thành `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- `SUPABASE_SERVICE_ROLE_KEY` dùng phía server cho Storage và Realtime; không thêm tiền tố `NEXT_PUBLIC_`.
- `SUPABASE_JWT_SECRET` là secret dùng ký token private Realtime, không phải anon key hay service-role key.
- `CHANNEL_SECRET` là secret riêng của ứng dụng để tạo tên kênh Realtime bằng HMAC.

Tạo giá trị cho `CHANNEL_SECRET`:

```bash
openssl rand -hex 32
```

### 3.4. Đăng nhập và địa chỉ ứng dụng

```dotenv
APP_URL="http://localhost:3000"
AUTH_URL="http://localhost:3000"
AUTH_SECRET="DIEN_CHUOI_NGAU_NHIEN"
NEXT_PUBLIC_TURNSTILE_SITE_KEY="DIEN_SITE_KEY"
TURNSTILE_SECRET_KEY="DIEN_SECRET_KEY"
```

Tạo giá trị cho `AUTH_SECRET`:

```bash
openssl rand -base64 32
```

#### Lấy Site Key và Secret Key của Cloudflare Turnstile

Hai key Turnstile được cấp khi tạo widget trên Cloudflare; không sinh bằng OpenSSL và không dùng Cloudflare API Token hay Global API Key thay thế.

1. Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) bằng tài khoản sẽ quản lý dịch vụ.
2. Mở **Turnstile**, chọn **Add widget**.
3. Đặt **Widget name**, ví dụ `Track Order - Production`.
4. Trong **Hostname management**, thêm hostname truy cập ứng dụng. Dùng widget riêng cho local nếu cần key thật; thêm `localhost` cho widget đó. Production dùng hostname thật như `orders.example.com`.
5. Chọn **Widget mode: Managed**, sau đó chọn **Create**.
6. Sao chép **Site Key** vào `NEXT_PUBLIC_TURNSTILE_SITE_KEY` và **Secret Key** vào `TURNSTILE_SECRET_KEY` trong `.env` hoặc cấu hình môi trường triển khai.

Với widget đã có, mở widget trong Turnstile để xem chi tiết; chỉnh hostname tại **Settings** rồi lưu. Tham khảo [hướng dẫn quản lý widget chính thức](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/).

Site Key dùng ở trình duyệt; Secret Key chỉ dùng ở server. Dự án đã tích hợp widget và xác minh token phía server, không cần chèn thêm mã nhúng. Turnstile có thể sử dụng ngay cả khi domain không dùng Cloudflare DNS/proxy. Xem [tổng quan Turnstile](https://developers.cloudflare.com/turnstile/get-started/).

#### Chạy local bằng bộ key kiểm thử

Nếu chỉ thử đăng nhập/đăng ký local, có thể dùng cặp key kiểm thử công khai của Cloudflare, luôn cho kết quả xác minh thành công:

```dotenv
NEXT_PUBLIC_TURNSTILE_SITE_KEY="1x00000000000000000000AA"
TURNSTILE_SECRET_KEY="1x0000000000000000000000000000000AA"
```

Cặp này dùng được trên `localhost` và không cần tạo widget riêng. Chỉ dùng cho local/test, không dùng production. Phải dùng cả hai key kiểm thử cùng nhau; secret thật sẽ từ chối token kiểm thử. Nguồn: [Cloudflare — Testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).

#### Kiểm tra sau khi cấu hình

- Kiểm tra `.env.local` hoặc biến trên nền tảng triển khai không ghi đè cặp key vừa đặt.
- Khởi động lại `npm run dev`; với bản triển khai, build/deploy lại vì Site Key là biến `NEXT_PUBLIC_*`.
- Mở `/login`, chờ widget xác minh rồi thử đăng nhập bằng tài khoản đã kích hoạt.
- Nếu widget báo hostname không hợp lệ, kiểm tra hostname trong cấu hình widget. Nếu xác minh phía server lỗi, kiểm tra Secret Key thuộc đúng widget/cặp key đang dùng.

Luồng đăng nhập/đăng ký có xác minh Turnstile phía server; để trống key sẽ không tạo ra chế độ bỏ qua CAPTCHA.

`APP_URL` và `AUTH_URL` nên thống nhất, gồm giao thức và cổng, không kèm đường dẫn. Khi đổi cổng local, cập nhật cả hai biến.

### 3.5. Tắt các tích hợp chưa sử dụng

Để chạy chức năng chính trước, giữ cấu hình thanh toán tự động và dọn dữ liệu ở trạng thái tắt:

```dotenv
STORAGE_AUTO_CLEANUP_ENABLED="false"
PAYMENT_FEATURE_ENABLED="false"
PAYMENT_PROVIDER="payos"
PAYMENT_PROVIDER_REQUESTS_ENABLED="false"
PAYMENT_WEBHOOK_INGEST_ENABLED="false"
PAYMENT_AUTO_APPROVAL_ENABLED="false"
PAYMENT_SHADOW_MODE="true"
PAYMENT_PUBLIC_QR_ENABLED="false"
PAYMENT_PUBLIC_REALTIME_ENABLED="false"
PAYMENT_EVIDENCE_ENABLED="false"
```

Nếu chưa dùng Web Push, giữ các biến sau trống như mặc định trong `.env.example`:

```dotenv
NEXT_PUBLIC_VAPID_PUBLIC_KEY=""
VAPID_PRIVATE_KEY=""
VAPID_SUBJECT=""
PUSH_WORKER_SECRET=""
```

`CRON_SECRET` bảo vệ endpoint bảo trì Storage. Khi dùng endpoint này, tạo secret riêng bằng `openssl rand -hex 32`. Cron không cần thiết cho lần chạy local đầu tiên.

## 4. Chuẩn bị Supabase Storage

Trong phần Storage của project Supabase:

1. Tạo bucket có tên chính xác **`photos`**.
2. Giữ bucket ở chế độ **private**.
3. Đảm bảo giới hạn bucket cho phép các ảnh ứng dụng hỗ trợ: JPEG, PNG, WebP, HEIC; giới hạn upload của ứng dụng là 5 MB/ảnh.

Ứng dụng cấp signed URL để upload và xem ảnh. Không cần chuyển bucket sang public để hiển thị ảnh. Migration database không thay thế bước tạo bucket này.

Bucket `payment-evidence` dành cho tính năng ảnh xác nhận thanh toán tùy chọn; chưa cần để chạy luồng cơ bản.

## 5. Khởi tạo database và Prisma Client

**Trước khi chạy, xác nhận hai connection string đang trỏ vào database phát triển mong muốn.** Các lệnh migration và seed thực sự ghi dữ liệu vào database đó.

```bash
npm run db:validate
npm run db:deploy
npx prisma generate
npx prisma migrate status
```

Ý nghĩa:

1. Kiểm tra Prisma schema và cấu hình cần thiết.
2. Áp các migration có sẵn trong `prisma/migrations`.
3. Sinh Prisma Client để ứng dụng truy cập database.
4. Kiểm tra còn migration nào chưa áp dụng hay không.

Với người mới cài dự án, dùng `db:deploy`. Chỉ dùng `db:migrate` khi chủ động sửa schema và cần tạo migration mới. Không dùng `prisma db push` để thay lịch sử migration.

## 6. Seed và tạo tài khoản đăng nhập local

### 6.1. Chỉ tạo dữ liệu nền

```bash
npx prisma db seed
```

Seed khởi tạo dữ liệu nền như permission, role, quy tắc thông báo, ngày nghỉ và giờ làm việc. Mặc định **không tạo tài khoản đăng nhập demo**.

### 6.2. Tạo tài khoản và dữ liệu demo

Trên database local/test, thêm vào `.env`:

```dotenv
SEED_DEMO_DATA="true"
SEED_DEMO_PASSWORD="THAY_BANG_MAT_KHAU_LOCAL_CUA_BAN"
```

Mật khẩu phải có ít nhất **12 ký tự** và không quá **72 byte UTF-8**. Sau đó chạy:

```bash
npx prisma db seed
```

Các tài khoản được tạo mới dùng chung mật khẩu bạn vừa cấu hình:

- **Admin:** `0987654321`.
- **Sales:** `0987654322`.
- **Điều phối:** `0987654323`.
- **Giao hàng 1:** `0987654324`.
- **Giao hàng 2:** `0987654325`.
- **Kế toán:** `0987654320`.

Sau khi seed xong, đặt `SEED_DEMO_DATA="false"` và bỏ `SEED_DEMO_PASSWORD` khỏi file nếu không còn cần. Tài khoản đã tạo vẫn tồn tại trong database.

**Seed không đổi mật khẩu hoặc cập nhật role/trạng thái của user đã có cùng số điện thoại.** Nếu đổi `SEED_DEMO_PASSWORD` rồi seed lại, tài khoản cũ vẫn dùng mật khẩu cũ; cần dùng chức năng quản trị để đặt lại mật khẩu.

Toàn bộ seed script bị chặn khi `NODE_ENV=production` hoặc `VERCEL_ENV=production`. Không dùng tài khoản demo để khởi tạo môi trường thật.

## 7. Chạy development server

```bash
npm run dev
```

Mở [http://localhost:3000/login](http://localhost:3000/login), đăng nhập bằng tài khoản admin demo và mật khẩu đã đặt ở bước 6.

Để dừng server, nhấn `Ctrl+C` trong terminal đang chạy.

Nếu cổng 3000 đã có chương trình khác sử dụng, sửa `APP_URL` và `AUTH_URL` thành `http://localhost:3001`, rồi chạy:

```bash
npm run dev -- --port 3001
```

Mở địa chỉ theo đúng cổng mới. Không giữ URL cấu hình ở cổng 3000 khi ứng dụng chạy cổng khác.

### Kiểm tra lần chạy đầu

1. Đăng nhập admin, mở dashboard và trang `/orders`.
2. Tạo một đơn hàng thử, mở chi tiết và cập nhật thông tin.
3. Upload một ảnh minh chứng rồi kiểm tra xem lại ảnh.
4. Mở ứng dụng trong hai cửa sổ để kiểm tra cập nhật Realtime.
5. Tạo link tracking và mở bằng cửa sổ riêng tư để kiểm tra truy cập công khai.
6. Nếu thử đăng ký tại `/register`, dùng admin vào `/users` để kích hoạt và gán role cho tài khoản mới.

Tài khoản tự đăng ký ban đầu chưa được kích hoạt và chưa có role, nên chưa thể đăng nhập ngay.

## 8. Chạy lại sau khi đã cài xong

Nếu source và dependencies không thay đổi, chỉ cần:

```bash
npm run dev
```

Sau khi nhận phiên bản source mới có dependencies hoặc migration thay đổi:

```bash
npm ci
npm run db:deploy
npx prisma generate
npm run dev
```

Không cần seed demo mỗi lần chạy. Chỉ chạy lại seed khi cần đồng bộ dữ liệu nền và đã kiểm tra nội dung seed phù hợp với môi trường.

## 9. Build và triển khai production

### 9.1. Kiểm tra trước khi triển khai

```bash
npm run ci
```

Lệnh này chạy lint, kiểm tra ranh giới module, TypeScript, Prisma schema, test và production build. Cần chuẩn bị biến môi trường phù hợp cho các bước tương ứng; CI không tự áp migration hay tạo tài khoản.

### 9.2. Cấu hình production

- Cấu hình các biến môi trường trên nền tảng triển khai, dùng database và Supabase key của môi trường thật.
- Đặt `APP_URL` và `AUTH_URL` về domain HTTPS thực tế; cấu hình Turnstile cho domain đó.
- Đặt secret riêng cho production, không mang tài khoản/secret demo sang.
- Giữ các feature flag tùy chọn tắt cho đến khi tích hợp đã được cấu hình và kiểm tra.
- Backup database và ảnh cần giữ trước khi áp migration vào hệ thống đang có dữ liệu.

**Ứng dụng kiểm tra HTTPS khi `NODE_ENV=production`.** Chạy bản production với `APP_URL=http://localhost:3000` có thể bị từ chối; để sử dụng local thông thường hãy dùng `npm run dev`. Khi kiểm thử bản production, cần origin HTTPS và cấu hình proxy/hostname phù hợp.

Database production mới cần quy trình khởi tạo dữ liệu nền và admin riêng trước khi sử dụng. Repository hiện chưa có script bootstrap production chuyên biệt; `prisma db seed` bị chặn ở production. Không bỏ chặn seed hoặc bật demo để xử lý bước này.

### 9.3. Triển khai Vercel

1. Import repository vào Vercel, chọn thư mục gốc chứa `package.json`.
2. Dùng framework Next.js, lệnh cài `npm ci`, lệnh build `npm run build`.
3. Khai báo biến môi trường cho đúng phạm vi Development/Preview/Production.
4. Từ môi trường quản trị có connection string đúng, chạy `npm run db:deploy` trước khi phiên bản mới nhận traffic.
5. Deploy và kiểm tra đăng nhập, đơn hàng, upload, tracking và Realtime bằng domain thật.
6. Cấu hình cron cho các tích hợp đã bật sau khi endpoint được triển khai.

`npm run build` chỉ sinh Prisma Client và build Next.js, **không chạy migration**. `vercel.json` hiện cấu hình region `sin1`; các cron Supabase được cấu hình riêng bằng SQL.

#### Import biến môi trường bằng CLI (tùy chọn)

`import-env.js` cần Node.js 22.x trở lên và Vercel CLI. Chạy `vercel link` và kiểm tra project được liên kết trước. Cấp `VERCEL_TOKEN` qua môi trường terminal/secret manager, không sửa token vào source. Chỉ định rõ file cấu hình và môi trường đích:

```bash
node import-env.js .env.deploy production
```

Thay `.env.deploy` bằng file cấu hình đã chuẩn bị ngoài Git. Script thực sự ghi biến lên Vercel, không tự deploy; nó bỏ qua biến `VERCEL_TOKEN`, không tự ghi đè biến đã tồn tại và trả mã lỗi nếu có biến import thất bại. Xử lý các lỗi trước khi deploy; không coi thông báo từng biến thành công là toàn bộ import đã hoàn tất.

### 9.4. Chạy trên máy chủ Node.js

Với source và dependencies đầy đủ trên server:

```bash
npm ci
npm run db:deploy
npm run build
```

Đặt reverse proxy HTTPS phía trước ứng dụng và cấu hình origin tương ứng, gồm header `X-Forwarded-Host` và `X-Forwarded-Proto: https`. Dùng trình quản lý tiến trình của máy chủ để giữ ứng dụng chạy sau khi đóng terminal.

Ngoài Vercel, `next.config.ts` bật output `standalone`. Chạy server bằng entrypoint standalone dưới đây; `npm run start` gọi `next start` và Next.js cảnh báo không hỗ trợ output này. Sau build, đưa tài nguyên tĩnh vào gói và khởi động:

```bash
cp -R public .next/standalone/
mkdir -p .next/standalone/.next
cp -R .next/static .next/standalone/.next/
HOSTNAME=0.0.0.0 PORT=3000 node .next/standalone/server.js
```

Cung cấp biến môi trường cho tiến trình trên máy chủ. Các giá trị `NEXT_PUBLIC_*` phải đúng ngay từ lúc build. Chọn một cách chạy server phù hợp, không chạy đồng thời hai tiến trình cùng cổng.

## 10. Các tích hợp tùy chọn

### Web Push

Tạo VAPID key:

```bash
npx web-push generate-vapid-keys
```

Điền:

```dotenv
NEXT_PUBLIC_VAPID_PUBLIC_KEY="PUBLIC_KEY_VUA_TAO"
VAPID_PRIVATE_KEY="PRIVATE_KEY_VUA_TAO"
VAPID_SUBJECT="mailto:ops@example.com"
PUSH_WORKER_SECRET="SECRET_NGAU_NHIEN_RIENG"
```

Thay email bằng địa chỉ liên hệ thực tế. Tạo worker secret bằng `openssl rand -hex 32`, sau đó khởi động lại hoặc build/deploy lại ứng dụng.

Khi cài hoặc rotate domain/secret cho toàn bộ hệ thống, ưu tiên chạy một lần [SQL canonical rebuild toàn bộ App Cron](docs/update-all-supabase-http-crons.sql). Cấu hình hiện tại chủ động tắt Payment, gỡ các payment cron cũ và chỉ tạo 4 job cho Web Push, Storage và housekeeping; các SQL riêng từng module chỉ dùng khi cần cấu hình độc lập.

Vào `/settings/notifications` để cấu hình thông báo và cấp quyền trình duyệt. Hướng dẫn cài đặt nằm tại `/settings/notifications/install-guide`.

Trên production, dùng [SQL cấu hình Web Push Cron](docs/notification/supabase-web-push-cron.sql). Điền domain và secret; script cập nhật/tạo Vault secret và có thể chạy lại an toàn. Secret phải khớp `PUSH_WORKER_SECRET` trên server. Cron gọi drain mỗi 5 phút và cleanup theo lịch trong SQL.

### Thanh toán tự động

Giữ các flag ở bước 3.5 tắt nếu chưa tích hợp. Với payOS, cần chuẩn bị `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `PAYOS_ORDER_CODE_PREFIX`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL` và `PAYMENT_WORKER_SECRET`.

- Credential provider chỉ được đặt phía server.
- Dùng prefix order code riêng cho từng môi trường nếu dùng chung kênh payOS.
- Webhook payOS có route `/api/webhooks/payments/payos`; SePay có route `/api/webhooks/payments/sepay`.
- Nếu chọn SePay, dùng `PAYMENT_PROVIDER=sepay` và cấu hình credential SePay tương ứng; đây là adapter dự phòng.
- Nếu bật ảnh xác nhận thanh toán, cấu hình bucket private theo `PAYMENT_EVIDENCE_BUCKET` (mặc định `payment-evidence`).

Tự duyệt còn yêu cầu `PaymentSettings.autoApprovalEnabled` trong database và shadow mode phải tắt; ảnh xác nhận cũng cần flag tương ứng trong database. Các flag yêu cầu provider, nhận webhook, tự duyệt, shadow mode và QR công khai điều khiển các phần khác nhau; không chỉ bật `PAYMENT_FEATURE_ENABLED` rồi coi như hoàn tất. Kiểm thử trên môi trường thử nghiệm trước khi bật tự duyệt trên dữ liệu thật.

Dùng [SQL cấu hình Payment Cron](docs/payments/supabase-payment-cron.sql) sau khi đã deploy ứng dụng và migration. Thay origin/worker secret đúng theo hướng dẫn đầu file; secret phải khớp `PAYMENT_WORKER_SECRET` của server.

### Quản lý dung lượng và tự dọn dữ liệu

Trang quản lý nằm tại `/settings/storage`, dành cho user có quyền `system_setting:view_manage`.

```dotenv
CRON_SECRET="SECRET_NGAU_NHIEN_RIENG"
STORAGE_AUTO_CLEANUP_ENABLED="false"
```

Dùng [SQL cấu hình Storage Cron](docs/storageManagement/storage-management-supabase-cron.sql), thay domain và secret trước khi chạy trên Supabase. Cron gọi `/api/internal/storage/maintenance`.

Giữ flag `false` để kiểm tra endpoint và dashboard trước. Chỉ bật `true` sau khi đã backup database/ảnh và thử cleanup trên staging. Khi tắt, hệ thống vẫn cập nhật thông tin dashboard nhưng dừng tạo hoặc xử lý tiếp các đợt auto cleanup.

**Chính sách hiện tại:** khi đạt ngưỡng cleanup, hệ thống có thể chọn đơn đã tạo từ 30 ngày trở lên, kể cả đơn chưa hoàn tất. Luồng này có thể xóa dữ liệu thanh toán liên quan và khác với điều kiện chặn xóa đơn thủ công. Người tiếp nhận phải xác nhận chính sách lưu giữ dữ liệu trước khi bật; xem chi tiết trong [agent.md](agent.md).

## 11. Các lệnh phát triển thường dùng

- `npm run dev`: chạy development server.
- `npm run build`: sinh Prisma Client và build production.
- `npm run start`: gọi `next start`, chỉ dùng với build không bật standalone; cấu hình máy chủ hiện tại dùng lệnh tại mục 9.4.
- `npm run lint`: chạy ESLint.
- `npm run lint:check`: chạy ESLint, không chấp nhận warning.
- `npm run lint:boundaries`: kiểm tra ranh giới import và import cycle.
- `npm run typecheck`: kiểm tra TypeScript.
- `npm run db:validate`: kiểm tra Prisma schema.
- `npm run db:deploy`: áp migration đã có.
- `npm run db:migrate -- --name ten_thay_doi`: tạo migration khi phát triển schema.
- `npx prisma generate`: sinh lại Prisma Client.
- `npx prisma db seed`: chạy seed theo cấu hình hiện tại.
- `npx prisma migrate status`: kiểm tra trạng thái migration.
- `npm test`: chạy toàn bộ kiểm thử Vitest.
- `npm run test:watch`: chạy kiểm thử ở chế độ theo dõi.
- `npm run test:notifications`: chạy kiểm thử sự kiện thông báo đơn hàng.
- `npm run ci`: chạy toàn bộ chuỗi kiểm tra, gồm build.

## 12. Xử lý lỗi thường gặp

### Thiếu biến môi trường hoặc ứng dụng dùng sai database

Kiểm tra `.env`, các biến trùng trong `.env.local` và biến đã export ở terminal. Không mặc định rằng sửa `.env.product` sẽ thay đổi `npm run dev`. Khởi động lại server sau khi sửa.

### Prisma không kết nối được database

Kiểm tra host, port, mật khẩu đã URL-encode, trạng thái project Supabase và quyền truy cập mạng. `DIRECT_URL` cần là kết nối session/direct phù hợp với migration. Nếu direct host không truy cập được do IPv6, kiểm tra session pooler.

### Báo thiếu bảng hoặc cột

Chạy `npx prisma migrate status`, xác nhận đúng database rồi chạy `npm run db:deploy` và `npx prisma generate`. Nếu migration lỗi ở `realtime.messages`, kiểm tra đang dùng Supabase có schema Realtime, không phải PostgreSQL thuần.

### Báo thiếu Prisma Client

Chạy `npx prisma generate` sau `npm ci`, rồi khởi động lại server.

### Không đăng nhập được

Kiểm tra Turnstile có hiển thị/xác minh thành công, site key khớp secret key, và hostname đúng. User phải được kích hoạt và có role. Với demo, xác nhận đã bật `SEED_DEMO_DATA` lúc seed. Seed lại không reset mật khẩu user cũ.

### Upload hoặc xem ảnh lỗi

Kiểm tra bucket `photos` tồn tại và private, các key cùng project, service-role key đúng, kích thước và định dạng ảnh được phép. Không chuyển bucket public để xử lý lỗi signed URL.

### Realtime không cập nhật

Kiểm tra `SUPABASE_JWT_SECRET`, `CHANNEL_SECRET`, anon key và các migration policy. Đăng nhập lại sau khi thay cấu hình; kiểm tra trình duyệt có kết nối được WebSocket Supabase.

### Link tracking sai domain hoặc lỗi origin

Kiểm tra `APP_URL` và `AUTH_URL` đúng địa chỉ đang sử dụng, không bị file khác ghi đè. Production bắt buộc HTTPS.

### Web Push chưa gửi

Kiểm tra đủ bộ VAPID key hợp lệ, quyền thông báo của trình duyệt, subscription, worker secret và cron. Các biến Web Push trong `.env.example` mặc định trống; cần điền key thực tế để bật tính năng.

### `npm run start` báo chưa có production build

Chạy `npm run build` thành công trước. Với output standalone mặc định ngoài Vercel, chạy server theo mục 9.4. Nếu chỉ cần phát triển local, dùng `npm run dev`.

## 13. Tài liệu và vị trí mã nguồn

- [package.json](package.json): scripts và dependencies.
- [.env.example](.env.example): danh sách biến môi trường mẫu.
- [prisma/schema.prisma](prisma/schema.prisma): schema database.
- [prisma/migrations](prisma/migrations): lịch sử migration.
- [prisma/seed.ts](prisma/seed.ts): dữ liệu nền và demo.
- [src/app](src/app): trang giao diện và API routes.
- [src/modules](src/modules): các module nghiệp vụ.
- [agent.md](agent.md): tài liệu kiến trúc và lưu ý bảo trì; đối chiếu code hiện tại khi có nội dung cũ.
- [docs/README.md](docs/README.md): danh mục hướng dẫn kỹ thuật, cấu hình tích hợp và SQL cron.
