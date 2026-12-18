# Giảm egress: realtime và ảnh đơn hàng

## Phạm vi

Ảnh Usage ngày 12/09/2026 do người dùng cung cấp: Storage 146.639 MB,
Shared Pooler 125.006 MB, Realtime 4.835 MB. Đây là một ngày quan sát, không
phải mức trung bình hay benchmark của bản sửa.

Mục tiêu vận hành: khoảng 50 MB **uncached** mỗi ngày ở tải hiện tại để còn
khả năng tăng tải gấp 3 (khoảng 4.65 GB trong 31 ngày). Không có cam kết đạt
mục tiêu trước khi đo production. Không giới hạn cứng request của người dùng
theo ngân sách này.

## Hành vi mới

- Danh sách chỉ query các trường cần hiển thị. Sự kiện realtime được gom tối
  đa 100 ID, mỗi đợt cách nhau ít nhất 5 giây; API kiểm tra lại quyền và bộ lọc
  cho từng đợt. Hàng bị xóa, ra khỏi bộ lọc hoặc mất quyền sẽ bị loại khỏi bảng.
  Sự kiện không rõ ID, reconnect hoặc tràn bộ đệm lấy lại trang đầu. Lỗi API
  quay về refresh trang một lần; không tạo vòng polling khi lỗi.
- Pagination và đồng bộ realtime chạy tuần tự. Hàng cũ ngoài cửa sổ đã tải sẽ
  được lấy bằng cursor, tránh chèn hàng rời rạc làm bỏ sót các hàng ở giữa.
  Tab ẩn, offline hoặc form dirty hoãn refresh đến khi có thể xử lý.
- Dashboard gom refresh tối thiểu 15 giây, cache dữ liệu bằng Next Data Cache
  với `revalidate: 15`. Khóa gồm actor, quyền hiện tại, ngày lọc và giới hạn.
  Kiểm tra quyền trước khi đọc cache. Các mutation đơn hàng và cleanup DB làm
  hết hạn tag sau commit. Revalidation theo thời gian có thể trả snapshot cũ
  trong lượt đầu trong lúc Next làm mới nền; mutation dùng `expire: 0`.
- URL ảnh nội bộ: ký trong 1 giờ, cache URL khoảng 58 phút. URL ảnh tracking:
  tối đa 15 phút, không ký vượt hạn tracking grant. Kiểm tra thời điểm hết hạn
  thực tế trước khi trả URL từ cache; không tin rằng cache hit luôn còn hạn.
  Quyền xem và danh sách ảnh vẫn được đọc/kiểm tra trước khi lấy URL.
- Upload tạo thumbnail trên browser (rộng tối đa 320 px, tối đa 128 KiB và
  nhỏ hơn file chính), rồi upload cả hai vào bucket private `photos`.
  Browser cache được đặt 1 giờ. Finalize kiểm tra metadata cả hai file trong
  cùng khóa order/path; xóa ảnh, xóa đơn và retention đều dọn thumbnail.
- Gallery chỉ tải thumbnail, lazy-load. Chỉ khi mở modal mới tải ảnh lớn.
  Nếu ảnh không có thumbnail (ảnh cũ hoặc browser không chuyển đổi được),
  hiển thị biểu tượng bấm mở, không tự tải file lớn để giả làm thumbnail.
  Không tự backfill ảnh cũ hoặc chuyển bucket sang public.

URL hết hạn không xóa bản ảnh đã tải vào browser. Khi URL lỗi lúc mở ảnh,
nút tải lại yêu cầu server đọc lại quyền và cấp URL còn hạn. Không coi TTL
là cơ chế thu hồi những bản ảnh người nhận đã có.

## Triển khai

1. Trỏ môi trường migration vào đúng database và kiểm tra các migration còn
   pending trước khi chạy. `npm run db:deploy` áp dụng **tất cả** migration
   pending, không chỉ migration của thay đổi này.
2. Áp dụng `20260914050000_delivery_photo_thumbnails` trước khi code mới nhận
   request. Migration chỉ thêm `thumbnailPath` và `thumbnailSize` nullable;
   dữ liệu cũ giữ NULL, không yêu cầu backfill, không thay RLS.
3. Build/deploy bằng quy trình hiện có (`npm run build`). Không cần biến môi
   trường, package, cron hoặc gói Supabase mới.
4. Nếu rollback code, giữ hai cột nullable. Code cũ vẫn chạy nhưng không hiểu
   việc dọn thumbnail; không duy trì lâu một worker cleanup phiên bản cũ sau
   khi hệ thống đã upload ảnh có thumbnail.

## Xác nhận sau deploy

- Hai tài khoản có quyền khác nhau: cập nhật/gán/bỏ gán/xóa đơn, thay bộ lọc,
  tải thêm trang rồi tạo sự kiện mới. Kiểm tra hàng thêm/bớt đúng quyền, cursor
  không bỏ sót, nhận/bỏ nhận đơn vẫn dùng phiên bản mới.
- DevTools Network: một sự kiện có ID dùng `/api/orders?ids=...`, không tải
  lại toàn bộ layout. Reconnect dùng snapshot trang đầu. Tab nền không gửi
  các request refresh danh sách liên tục.
- Upload ảnh mới: cả file chính và thumbnail được finalize; gallery chỉ có
  request thumbnail. Bấm mở mới thấy request file chính. Refresh chi tiết
  trong khoảng cache dùng lại cùng URL; ảnh vẫn ở bucket private.
- Xóa ảnh/đơn và kiểm tra cả hai object được dọn. Thử ảnh cũ không có thumbnail,
  file chuyển đổi lỗi, tracking không có scope ảnh và tracking hết hạn.
- So sánh Usage sau 3–7 ngày có khối lượng công việc tương đương: Storage,
  Shared Pooler và Realtime riêng biệt; ghi thêm số đơn, lượt cập nhật, số
  người/tab hoạt động và lượt mở ảnh. Không suy ra egress chỉ từ kích thước
  JSON trong browser (đó không phải toàn bộ traffic Supavisor).

Tham khảo: [Supabase CDN và signed URL](https://supabase.com/docs/guides/storage/cdn/smart-cdn),
[Next Data Cache](https://nextjs.org/docs/app/api-reference/functions/unstable_cache),
[Invalidation theo tag](https://nextjs.org/docs/app/api-reference/functions/revalidateTag).
