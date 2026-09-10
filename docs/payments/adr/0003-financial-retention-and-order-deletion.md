# ADR 0003 — Retention tài chính và xóa Order

- Trạng thái: Accepted
- Ngày: 2026-08-28

## Quyết định

Order chỉ được hard-delete khi chưa có transaction, allocation, evidence hoặc financial decision. Khi đã có hoạt động tài chính, nghiệp vụ phải chuyển Order sang `CANCELLED`; database FK `Restrict`/`SetNull` là lớp bảo vệ cuối.

Raw webhook/header allowlist, note khách hàng và evidence object được purge sau 90 ngày. Normalized transaction, provider identifiers, allocation, decision, file hash/size/MIME/timestamps và immutable audit metadata được giữ để truy vết.

Không dùng cascade delete cho transaction, finalized evidence hoặc payment audit.

## Phạm vi áp dụng hiện tại

Quyết định này mô tả bảo vệ khi xóa đơn thủ công và retention của module Payment. Auto cleanup Storage được bổ sung sau đó có luồng xóa riêng, có thể xóa allocation, evidence, review, provider request và intent liên quan. Xem mục 11 trong [hướng dẫn bảo trì](../../../agent.md); không suy ra rằng các chặn xóa thủ công cũng bảo vệ dữ liệu khỏi auto cleanup.
