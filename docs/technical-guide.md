# Hướng dẫn kỹ thuật và vận hành

Track Order Status App • Rà soát tài liệu ngày 10/09/2026.

Tài liệu dành cho người phát triển và vận hành. Hướng dẫn cài đặt đầy đủ nằm trong [README](../README.md); quy tắc kiến trúc và bảo trì nằm trong [agent.md](../agent.md). Ưu tiên schema, migration và mã nguồn hiện tại khi có khác biệt.

## 1. Kiến trúc và dữ liệu

Next.js 16, React 19, TypeScript, Prisma 6, PostgreSQL/Supabase, Auth.js/NextAuth 5 beta. Phiên bản chính xác theo `package-lock.json`.

- `src/app`: trang, route handler và ghép giao diện.
- `src/modules`: nghiệp vụ orders, authz, tracking, notifications, payments, users, roles, calendar và các module liên quan.
- `src/infrastructure`, `src/lib`: database, xác thực, logging, Supabase và tiện ích server.
- `prisma/schema.prisma`, `prisma/migrations`: mô hình dữ liệu và lịch sử thay đổi; `prisma/seed.ts`: dữ liệu nền/local.
- `src/modules/help/catalog.server.ts`: hướng dẫn thao tác trong app.

Luồng phụ thuộc: trang/route → adapter module → application → domain/infrastructure. Quyền phải kiểm tra phía server, gồm cả phạm vi từng đơn. Mutation đơn dùng `version` để phát hiện cập nhật đồng thời; ghi dữ liệu, audit và thông báo trong transaction, phát tín hiệu Realtime/Push sau commit.

Dữ liệu chính gồm User/Role/Permission, Order/OrderStatusLog/DeliveryPhoto, lịch/cấu hình, tracking token, notification inbox và push outbox. Tra schema khi cần tên trường/quan hệ đầy đủ. Ảnh lưu ở Storage; database lưu metadata và storage key. Xóa đơn là hard delete; không có thao tác khôi phục đơn trực tiếp trong app.

## 2. Chạy local

Dùng Node.js 22.x theo hướng dẫn cài đặt trong README, npm, project Supabase thử nghiệm và cấu hình Turnstile phù hợp hostname. Migration có tích hợp Supabase Realtime nên PostgreSQL thuần chưa đủ cho toàn bộ app.

```bash
npm ci
# Chỉ sao chép khi chưa có .env, tránh ghi đè cấu hình đang dùng.
cp .env.example .env
# Điền cấu hình môi trường thử nghiệm trước các lệnh tiếp theo.
npm run db:validate
npm run db:deploy
npx prisma generate
npx prisma db seed
npm run dev
```

Seed bị chặn ở production. Demo user/order chỉ được tạo khi bật `SEED_DEMO_DATA=true` và cung cấp `SEED_DEMO_PASSWORD` hợp lệ; chỉ dùng trên môi trường thử. Production mới cần quy trình cấp dữ liệu nền/admin được thử và ghi nhận riêng; không bỏ chặn seed để khởi tạo tùy tiện.

## 3. Cấu hình và dịch vụ

Đối chiếu [file môi trường mẫu](../.env.example), không đưa secret thật vào tài liệu/repository.

- DB: `DATABASE_URL` dùng runtime; `DIRECT_URL` dùng migration, cùng đúng project.
- Origin/auth: `APP_URL`, `AUTH_URL`, `AUTH_SECRET`; production dùng origin HTTPS đúng domain.
- Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; service-role chỉ ở server.
- Chống bot: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
- Realtime: `SUPABASE_JWT_SECRET`, `CHANNEL_SECRET`; kiểm tra private channel/policy với phiên và quyền thực tế.
- Push: cặp VAPID, `VAPID_SUBJECT`, `PUSH_WORKER_SECRET`.
- Maintenance: `CRON_SECRET`, `STORAGE_AUTO_CLEANUP_ENABLED`; để cleanup `false` ở lần triển khai mới cho đến khi xác nhận chính sách và backup.

Bucket ảnh giao hàng là `photos`, private. Luồng upload dùng signed ticket → upload trực tiếp → finalize; không thay storage key bằng public URL. Tracking dùng token ngẫu nhiên, DB chỉ lưu hash; dữ liệu công khai bị giới hạn theo scope và link có thể thu hồi.

Push dùng inbox/outbox bền vững. Áp [SQL Push](notification/supabase-web-push-cron.sql) sau khi điền đúng URL/secret: drain mỗi 5 phút, cleanup hằng ngày. Kiểm tra Vault đã có secret trước khi chạy lại script. Maintenance dùng [SQL Storage](storageManagement/storage-management-supabase-cron.sql). Kiểm tra lịch, HTTP response và worker health; code có endpoint không chứng minh scheduler đã được cấu hình.

## 4. Triển khai, sao lưu và quay lui

1. Chốt commit, Vercel project/domain, Supabase project, cấu hình và người triển khai. Đối chiếu production thực tế; tài liệu này chưa xác nhận dashboard dịch vụ.
2. Trên môi trường thử, chạy `npm run ci` và thử các luồng chính. Lệnh này gồm lint, boundary, typecheck, schema validation, test và build.
3. Sao lưu database **và nội dung object Storage riêng**. Lưu danh mục cấu hình, Cron/Vault, bucket/policy và phiên bản code; thử khôi phục trên project riêng.
4. Review/thử migration trên bản sao dữ liệu. Chạy `npm run db:deploy` với kết nối production đã đối chiếu, rồi deploy code tương thích qua Vercel. Build không tự chạy migration; không thay migration bằng `db push`.
5. Kiểm tra đăng nhập, quyền, tạo/cập nhật đơn, ảnh, tracking và thông báo; lưu deployment ID, log và kết quả.

Nếu lỗi code, quay về deployment ổn định còn tương thích schema. Quay lui code không hoàn tác migration hay cấu hình dịch vụ; nếu schema không tương thích, cần bản vá hoặc restore đã thử. Khi đổi domain, cập nhật origin, Turnstile, URL worker/webhook và kiểm tra thiết bị Push. Khi cleanup có vấn đề, tắt cờ và dừng job; dữ liệu đã xóa cần backup để phục hồi.

## 5. Payment — chỉ dành cho kỹ thuật

Module `src/modules/payments` hỗ trợ payOS và phương án SePay. Trạng thái thanh toán tách biệt trạng thái giao hàng. Có QR/payment request, webhook, chứng từ, kiểm tra thủ công, đối soát và worker; không suy ra tính năng đã bật từ việc có mã nguồn.

- Cấu hình provider và khóa theo [hướng dẫn triển khai payment](payments/deploy-instructions.md). Chọn một provider, dùng kênh riêng mỗi môi trường; không đổi prefix payOS sau khi phát hành request.
- Lần triển khai mới: các cờ feature/request/ingest/auto/public QR/public Realtime/evidence tắt, `PAYMENT_SHADOW_MODE=true`. Các cờ cụ thể theo `src/modules/payments/config.ts` và `.env.example`.
- Worker dùng `PAYMENT_WORKER_SECRET` khớp Vault; lịch/endpoint tại [SQL payment](payments/supabase-payment-cron.sql). Kiểm tra `/api/internal/payments/health` và webhook `/api/webhooks/payments/payos` theo cấu hình.
- Auto-confirm cần đồng thời feature + ingest bật, `PAYMENT_AUTO_APPROVAL_ENABLED=true`, `PaymentSettings.autoApprovalEnabled=true`, shadow tắt và thỏa điều kiện nghiệp vụ. Shadow/giao dịch khớp chưa tự đồng nghĩa `PAID`.
- Trước khi bật, thử chữ ký sai, webhook lặp, sai/thiếu/thừa tiền, duyệt/từ chối và đối soát trên môi trường phù hợp. Lưu kết quả riêng trong hồ sơ kỹ thuật.
- Backup cả evidence và dữ liệu giao dịch. Khi nghi tự xác nhận sai, tắt auto-approval và redeploy, giữ dữ liệu/audit để kiểm tra. Ràng buộc lưu giữ/xóa đơn xem [ADR dữ liệu tài chính](payments/adr/0003-financial-retention-and-order-deletion.md).

## 6. Chẩn đoán

- Đăng nhập lỗi: active/role, origin, Turnstile và auth secret.
- Không đọc/ghi DB: kết nối đúng project, migration status, log deployment.
- Ảnh lỗi: bucket private, service-role, signed URL và finalize.
- Realtime/Push lỗi: JWT/policy, quyền thiết bị, VAPID, queue và lịch worker. Không đổi VAPID tùy tiện vì thiết bị có thể phải đăng ký lại.
- Worker trả 401: Bearer secret trên app và Vault; lỗi kết nối: URL/domain và lớp bảo vệ deployment.
- Xung đột đơn: tải dữ liệu mới; không sửa thẳng DB để né `version`.
