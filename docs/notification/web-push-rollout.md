# Web Push rollout

## 1. Tạo cấu hình cố định

Chạy một lần và lưu kết quả trong password manager/secret manager, không commit:

```bash
npx web-push generate-vapid-keys
openssl rand -hex 32
```

Cấu hình một bộ VAPID ổn định cho từng môi trường. Dùng bộ riêng cho local/staging và production:

```text
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<publicKey>
VAPID_PRIVATE_KEY=<privateKey>
VAPID_SUBJECT=mailto:<operations email>
PUSH_WORKER_SECRET=<output openssl>
```

Không rotate VAPID key tùy tiện: subscription hiện tại gắn với public key. Khi cần rotate, phải yêu cầu thiết bị subscribe lại.

## 2. Deploy ứng dụng trước khi bật cron

- Xác nhận Vercel Function hỗ trợ `maxDuration = 60` trên gói hiện tại.
- Deploy API, sender, `public/sw.js` và UI.
- Kiểm tra `/manifest.webmanifest` và `/sw.js` trả HTTP 200 trên production.
- Gọi health bằng secret; trước khi cron chạy lần đầu, HTTP 503 `CRON_STALE` là đúng:

```bash
curl -i \
  -H "Authorization: Bearer $PUSH_WORKER_SECRET" \
  https://YOUR_PRODUCTION_DOMAIN/api/internal/push/health
```

## 3. Supabase Vault và Cron

Mở [supabase-web-push-cron.sql](./supabase-web-push-cron.sql), thay placeholder trong SQL Editor rồi chạy. Script có thể chạy lại an toàn và sẽ cập nhật Vault/job hiện có.

- `drain-web-push-every-5-minutes`: fallback drain tối đa 50 delivery, concurrency 8; push mới vẫn được drain ngay sau mutation.
- `cleanup-web-push-daily`: chạy 00:08 UTC, xóa terminal delivery và inactive subscription đủ điều kiện sau 30 ngày.
- URL và bearer secret chỉ nằm trong Vault.

Sau lần cron drain thành công tiếp theo (lịch mỗi 5 phút), kiểm tra health trả HTTP 200 kể cả khi queue rỗng. Chẩn đoán cron bằng:

```sql
select * from cron.job_run_details order by start_time desc limit 20;
select * from net._http_response order by created desc limit 20;
```

## 4. Canary đa nền tảng

Canary một user cho mỗi role thực tế:

- Android Chrome: browser và installed PWA nếu có.
- Desktop Chrome/Edge/Firefox/Safari theo thiết bị công ty.
- iPhone/iPad iOS 16.4+: bắt buộc Add to Home Screen và mở từ icon.

Với từng thiết bị, kiểm tra:

1. Không có permission prompt khi chỉ mở trang.
2. Bấm “Bật thông báo” mới xuất hiện prompt.
3. Subscription xuất hiện trong API nhưng response không có endpoint/key.
4. Mutation order tạo inbox, realtime và PushDelivery trong cùng pipeline.
5. Push xuất hiện khi đóng tab/khóa màn hình.
6. Click notification deep-link đúng và mark-read.
7. Nhiều thiết bị cùng user đều nhận.
8. Tắt trên một thiết bị không ảnh hưởng thiết bị còn lại.
9. Logout làm subscription của thiết bị inactive.
10. Vô hiệu hóa user làm tất cả subscription inactive.
11. Tạm dừng cron: health báo `CRON_STALE` sau 12 phút; delivery đã đến hạn nhưng chưa xử lý quá 5 phút báo `QUEUE_STALE`; lock xử lý quá 6 phút báo `PROCESSING_STALE`.
12. Gỡ hoặc làm sai VAPID secret: health báo `CONFIGURATION_ERROR`, delivery vẫn ở hàng đợi và không bị chuyển `DEAD`.
13. Khôi phục cron: queue được drain/retry và health trở lại HTTP 200.

Theo dõi trang `/settings/notifications/manage` và structured logs trong 48 giờ trước khi mở toàn bộ nhân viên.
