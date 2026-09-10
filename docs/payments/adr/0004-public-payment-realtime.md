# ADR 0004 — Public payment realtime

- Trạng thái: Accepted
- Ngày: 2026-08-28

## Quyết định

Tracking token phải có scope `payment:view` hoặc `payment:evidence:create`; token cũ không được backfill. Snapshot, realtime credential và upload đều kiểm tra token chưa hết hạn/revoke cùng scope tương ứng.

Public realtime credential có TTL ngắn, chỉ receive trên topic payment riêng và không có INSERT policy. Event không chứa dữ liệu tài chính nhạy cảm và chỉ là tín hiệu; client fetch lại sanitized snapshot từ PostgreSQL sau event/reconnect. Polling 15 giây là fallback bắt buộc.

Public DTO không chứa provider ID, bank reference, raw content, review note hoặc user nội bộ.
