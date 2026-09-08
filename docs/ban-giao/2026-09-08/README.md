# Bộ tài liệu bàn giao Track Order Status App

Ngày chuẩn bị: 08/09/2026. Gồm 5 tài liệu Word, bản văn bản để cập nhật, mẫu env không chứa khóa và 3 SQL Cron lấy từ repository.

Mã nguồn tham chiếu: working tree tại ngày soạn; HEAD e6daf07c0e2b68595877dfecc2e6ee19d95f6ce2. Có thay đổi chưa commit, nên HEAD này không đại diện đầy đủ nội dung tài liệu hoặc phiên bản production. Chốt commit/tag trước khi ký.

Đọc theo thứ tự 01 → 05. Điền các trường [Điền], [chốt trước khi ký] và kết quả thực tế. File 02 lấy nội dung thao tác từ catalog hướng dẫn hiện có trong app; các phần chỉ áp dụng khi người dùng có quyền tương ứng.

Chưa truy cập dashboard Vercel/Supabase hoặc chạy deploy, migration, giao dịch và restore. Checklist nghiệm thu chưa được đánh dấu đạt. Chưa tạo gói mã nguồn hoặc chuyển khóa, tài khoản, dữ liệu cho khách.

File .env.product thật được bên vận hành bàn giao riêng. File mẫu bổ sung APP_URL, PAYMENT_WORKER_SECRET và PAYMENT_EVIDENCE_BUCKET để đối chiếu; không suy ra trạng thái production từ sự có/không có biến trong file local.

Trước khi gửi: hoàn thiện thông tin khách hàng, domain, commit/deployment, tài sản đã giao, phạm vi bảo trì và các kết quả kiểm tra. Xem lưu ý seed/admin, JWT HS256 và secret Vault bị trùng tại tài liệu 03.
