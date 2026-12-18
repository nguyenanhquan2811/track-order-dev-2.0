# Thứ tự deploy

Khi dung lượng database hoặc Storage đạt 90%, cleanup có thể chọn tối đa 200 đơn đã tạo từ đủ **30 ngày**, ở **mọi trạng thái**, kể cả đơn đang giao. Đây là xóa vĩnh viễn và có thể xóa cả dữ liệu thanh toán liên quan. Giữ `STORAGE_AUTO_CLEANUP_ENABLED=false` cho đến khi người vận hành xác nhận chính sách lưu giữ và đã thử khôi phục backup.
## 1. Backup logical database và các Storage object cần giữ.

## 2. Trên Vercel Production Environment, đặt:
   - CRON_SECRET=<openssl rand -hex 32>
   - STORAGE_AUTO_CLEANUP_ENABLED=false
   - Các biến Supabase/Database/Auth hiện có.
   - APP_URL hoặc AUTH_URL phải đúng domain HTTPS production.

## 3. Chạy npx prisma migrate deploy. Sau đó chạy `npx prisma migrate status` để xác nhận không còn migration pending.

## 4. Deploy Vercel.

## 5. Gọi endpoint maintenance thủ công khi flag vẫn tắt:
> chạy trong terminal tại local
```bash
curl -X POST \
  -H "Authorization: Bearer <CRON_SECRET>" \
  https://your-app.vercel.app/api/internal/storage/maintenance
```

> Kết quả mong đợi trên tab log/console:
{
  "success": true,
  "message": "Thao tác thành công.",
  "processed": 0,
  "runId": null,
  "databaseBytes": "30387347",
  "storageBytes": "1493846",
  "autoCleanupEnabled": false
}

## 6. Đăng nhập admin và kiểm tra trang /settings/storage.

## 7. Thay domain/secret
> trong [storage-management-supabase-cron.sql](./storage-management-supabase-cron.sql)

>  rồi chạy trên Supabase SQL Editor.

> Đây là mô hình chính thức dùng pg_cron + pg_net + Vault. Supabase Cron, Supabase Vault

## 8. Xác nhận cron trả HTTP 200.

> Để xác nhận Supabase Cron thực sự gọi endpoint và nhận HTTP 200, đợi qua mốc đầu giờ tiếp theo rồi chạy trong Supabase SQL Editor:

```sql
select
  id,
  status_code,
  error_msg,
  content,
  created
from net._http_response
where created > now() - interval '2 hours'
order by created desc
limit 20;
```
> Kết quả thành công phải có:

- status_code = 200
- error_msg là null
- content chứa JSON tương tự:
```json
{
  "success": true,
  "processed": 0,
  "runId": null,
  "autoCleanupEnabled": false
}
```


> Kiểm tra đồng thời job Cron:

```sql
select
  status,
  start_time,
  end_time,
  return_message
from cron.job_run_details
where jobid = (
  select jobid
  from cron.job
  where jobname = 'storage-maintenance-hourly'
)
order by start_time desc
limit 10;
```

> Cần phân biệt:

- cron.job_run_details.status = 'succeeded': câu SQL của Cron đã chạy.
- net._http_response.status_code = 200: Vercel endpoint thực sự trả thành công.

> Phải kiểm tra cả hai. Ngoài ra, sau lần Cron thành công, /settings/storage sẽ cập nhật “Thành công gần nhất” theo đúng thời điểm đầu giờ.

## 9. Sau backup và staging test, đổi STORAGE_AUTO_CLEANUP_ENABLED=true rồi redeploy.
