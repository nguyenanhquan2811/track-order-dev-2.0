# Tài liệu kỹ thuật và cấu hình

## Cài đặt và bảo trì

- [README dự án](../README.md): cài đặt local, biến môi trường, database, triển khai và xử lý lỗi.
- [Hướng dẫn kỹ thuật và vận hành](technical-guide.md): kiến trúc tổng quan, tích hợp, backup và quay lui.
- [Quy tắc bảo trì](../agent.md): module, phân quyền, dữ liệu và các lưu ý khi sửa code.

## Cấu hình tích hợp

- [SQL canonical rebuild toàn bộ App Cron](update-all-supabase-http-crons.sql): lựa chọn chính khi cài hoặc rotate toàn hệ thống.
- [Thanh toán payOS/SePay](payments/deploy-instructions.md) và [SQL Payment Cron standalone](payments/supabase-payment-cron.sql).
- [Web Push](notification/web-push-rollout.md) và [SQL Web Push Cron standalone](notification/supabase-web-push-cron.sql).
- [Quản lý dung lượng và auto cleanup](storageManagement/auto-clean-rollout.md) và [SQL Storage Cron](storageManagement/storage-management-supabase-cron.sql).

## Quyết định kỹ thuật Payment

- [Contract triển khai](payments/implementation-contract.md).
- [Ranh giới module và nguồn dữ liệu](payments/adr/0001-payment-boundary-and-source-of-truth.md).
- [Định danh provider và chống xử lý trùng](payments/adr/0002-provider-identity-and-idempotency.md).
- [Lưu giữ dữ liệu và xóa đơn](payments/adr/0003-financial-retention-and-order-deletion.md).
- [Realtime thanh toán công khai](payments/adr/0004-public-payment-realtime.md).

Ưu tiên schema, migration và mã nguồn hiện tại khi có khác biệt với quyết định kỹ thuật cũ. Các hướng dẫn không xác nhận trạng thái triển khai thực tế. Điền domain và secret trên môi trường triển khai; không lưu giá trị thật vào repository.

- [Giảm egress: realtime, cache và thumbnail](performance/egress-optimization.md) — hành vi, migration và cách đo sau deploy.
