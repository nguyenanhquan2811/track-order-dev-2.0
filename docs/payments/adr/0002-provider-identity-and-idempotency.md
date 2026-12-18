# ADR 0002 — Provider identity và idempotency

- Trạng thái: Accepted
- Ngày: 2026-08-28

## Quyết định

`BankTransaction` là canonical transaction. Mỗi định danh bên ngoài được lưu ở `ProviderTransactionIdentifier`, unique theo `(provider, namespace, externalId)`.

SePay webhook v1 dùng transaction ID dạng số; API v2 dùng UUID. Hai nguồn được correlation bằng alias đã biết hoặc exact composite account/reference/time/direction/amount/content. Correlation có nhiều ứng viên luôn tạo review case, không tự merge và không auto-approve.

Webhook delivery được deduplicate độc lập bằng fingerprint của raw body/timestamp/signature. Side effects sử dụng database constraints và idempotency key, không phụ thuộc việc provider retry.
