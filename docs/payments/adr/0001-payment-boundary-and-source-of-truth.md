# ADR 0001 — Payment boundary và nguồn sự thật

- Trạng thái: Accepted
- Ngày: 2026-08-28

## Quyết định

Payment là một module nghiệp vụ độc lập trong modular monolith. Route và Server Action chỉ làm adapter; application command điều phối transaction; domain giữ state machine/matcher thuần; infrastructure chứa Prisma, SePay, Supabase Storage/Realtime và worker adapters.

PostgreSQL là nguồn sự thật. Webhook, worker retry, API reconciliation, polling và realtime đều phải hội tụ về cùng dữ liệu chuẩn hóa trong database. Realtime chỉ là tín hiệu để client fetch lại snapshot.

Schema Prisma, migration mới nhất và implementation đã chạy CI là nguồn đúng về trạng thái hiện tại. Tài liệu refactor lịch sử không được dùng để suy ra delete policy hoặc schema runtime.

## Hệ quả

- Không gọi network trong database transaction hoặc pure domain code.
- Mọi amount qua boundary là decimal string; `bigint` chỉ tồn tại ở server/database.
- Public DTO riêng, không tái sử dụng internal transaction DTO.
- Feature flags mặc định tắt để expand migration có thể deploy độc lập.
