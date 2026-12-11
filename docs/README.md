# Tài liệu kỹ thuật và cấu hình

## Điểm vào cho agent

- [Repo map theo nhiệm vụ](repo-map.md): chọn luồng cần sửa, tìm file quyết định hành vi và test cần chạy; không cần đọc toàn bộ repo.

## Cài đặt và bảo trì

- [README dự án](../README.md): cài đặt local, biến môi trường, database, triển khai và xử lý lỗi.
- [Hướng dẫn kỹ thuật và vận hành](technical-guide.md): kiến trúc tổng quan, tích hợp, backup và quay lui.
- [Quy tắc bảo trì](../agent.md): module, phân quyền, dữ liệu và các lưu ý khi sửa code.

## Cấu hình tích hợp

- [SQL canonical rebuild toàn bộ App Cron](update-all-supabase-http-crons.sql): lựa chọn chính khi cài hoặc rotate toàn hệ thống.
- [Web Push](notification/web-push-rollout.md) và [SQL Web Push Cron standalone](notification/supabase-web-push-cron.sql).
- [Triển khai ảnh nhập kho (`production-receipts`)](technical-guide.md#runbook-production-receipts): tạo bucket riêng, áp migration chứng từ, kiểm thử và chẩn đoán lỗi upload.
- [Quản lý dung lượng và auto cleanup](storageManagement/auto-clean-rollout.md) và [SQL Storage Cron](storageManagement/storage-management-supabase-cron.sql).
