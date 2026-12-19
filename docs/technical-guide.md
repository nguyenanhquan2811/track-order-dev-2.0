# Hướng dẫn kỹ thuật và vận hành

Track Order Status App • Rà soát tài liệu ngày 10/09/2026.

Tài liệu dành cho người phát triển và vận hành. Hướng dẫn cài đặt đầy đủ nằm trong [README](../README.md); quy tắc kiến trúc và bảo trì nằm trong [agent.md](../agent.md). Ưu tiên schema, migration và mã nguồn hiện tại khi có khác biệt.

## 1. Kiến trúc và dữ liệu

Next.js 16, React 19, TypeScript, Prisma 6, PostgreSQL/Supabase, Auth.js/NextAuth 5 beta. Phiên bản chính xác theo `package-lock.json`.

- `src/app`: trang, route handler và ghép giao diện.
- `src/modules`: nghiệp vụ orders, authz, tracking, notifications, payments, users, roles, calendar và các module liên quan.
- `src/infrastructure`, `src/lib`: database, xác thực, logging, Supabase và tiện ích server.
- `prisma/schema.prisma`, `prisma/migrations`: mô hình dữ liệu và lịch sử thay đổi; `prisma/seed.ts`: dữ liệu nền/local.
- `src/modules/help/catalog.server.ts`: hướng dẫn thao tác trong app.

Luồng phụ thuộc: trang/route → adapter module → application → domain/infrastructure. Quyền phải kiểm tra phía server, gồm cả phạm vi từng đơn. Mutation đơn dùng `version` để phát hiện cập nhật đồng thời; ghi dữ liệu, audit và thông báo trong transaction, phát tín hiệu Realtime/Push sau commit.

Dữ liệu chính gồm User/Role/Permission, Order/OrderStatusLog/DeliveryPhoto, lịch/cấu hình, tracking token, notification inbox và push outbox. Tra schema khi cần tên trường/quan hệ đầy đủ. Ảnh lưu ở Storage; database lưu metadata và storage key. Xóa đơn là hard delete; không có thao tác khôi phục đơn trực tiếp trong app.

## 2. Chạy local

Dùng Node.js 22.x theo hướng dẫn cài đặt trong README, npm, project Supabase thử nghiệm và cấu hình Turnstile phù hợp hostname. Migration có tích hợp Supabase Realtime nên PostgreSQL thuần chưa đủ cho toàn bộ app.

```bash
npm ci
# Chỉ sao chép khi chưa có .env, tránh ghi đè cấu hình đang dùng.
cp .env.example .env
# Điền cấu hình môi trường thử nghiệm trước các lệnh tiếp theo.
npm run db:validate
npm run db:deploy
npx prisma generate
npx prisma db seed
npm run dev
```

Seed bị chặn ở production. Demo user/order chỉ được tạo khi bật `SEED_DEMO_DATA=true` và cung cấp `SEED_DEMO_PASSWORD` hợp lệ; chỉ dùng trên môi trường thử. Production mới cần quy trình cấp dữ liệu nền/admin được thử và ghi nhận riêng; không bỏ chặn seed để khởi tạo tùy tiện.

## 3. Cấu hình và dịch vụ

Đối chiếu [file môi trường mẫu](../.env.example), không đưa secret thật vào tài liệu/repository.

- DB: `DATABASE_URL` dùng runtime; `DIRECT_URL` dùng migration, cùng đúng project.
- Origin/auth: `APP_URL`, `AUTH_URL`, `AUTH_SECRET`; production dùng origin HTTPS đúng domain.
- Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; service-role chỉ ở server.
- Chống bot: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
- Realtime: `SUPABASE_JWT_SECRET`, `CHANNEL_SECRET`; kiểm tra private channel/policy với phiên và quyền thực tế.
- Push: cặp VAPID, `VAPID_SUBJECT`, `PUSH_WORKER_SECRET`.
- Maintenance: `CRON_SECRET`, `STORAGE_AUTO_CLEANUP_ENABLED`; để cleanup `false` ở lần triển khai mới cho đến khi xác nhận chính sách và backup.

Bucket ảnh giao hàng là `photos`. Luồng upload dùng signed ticket → upload trực tiếp → finalize; database luôn lưu storage key. App đọc cấu hình bucket qua service-role (cache 5 phút): public dùng URL cố định để các lượt xem chia sẻ CDN cache, private hoặc lỗi đọc cấu hình dùng signed URL dự phòng. Tracking dùng token ngẫu nhiên, DB chỉ lưu hash; dữ liệu trang/API vẫn giới hạn theo scope và link có thể thu hồi. URL ảnh public đã nhận không hết hạn cùng tracking token.

Ảnh hàng hóa và ảnh phiếu giao hàng tại bước **Xác nhận nhập kho** dùng bucket private riêng. Không áp cấu hình public/CDN của `photos` bên dưới cho luồng này; xem [runbook `production-receipts`](#runbook-production-receipts).

Các helper trình duyệt ở [`shared/utils/upload-photos-helper.ts`](../src/shared/utils/upload-photos-helper.ts): `compressImage`/`compressImages` nén ảnh, `uploadSignedFile` gửi file lên Storage bằng lượt tải server đã cấp. Ảnh nhập kho vượt 5 MiB được nén trước khi xin lượt tải; nếu vẫn vượt giới hạn, app báo chọn ảnh nhỏ hơn. Ảnh vừa giới hạn được giữ nguyên. Server vẫn kiểm quyền và xác minh đúng file đã tải lên, không đổi cấu hình triển khai.

### Cache ảnh và giảm egress

- Ảnh mới và thumbnail gửi `cacheControl: 604800` (7 ngày). Mỗi upload có UUID mới, không ghi đè ảnh cùng key. Ảnh cũ giữ metadata TTL hiện có; không cần tải xuống/upload lại hàng loạt.
- Bucket private: tái sử dụng signed URL nội bộ tối đa 7 ngày; tracking tối đa 15 phút và không cấp vượt hạn grant. Đây là thời hạn cấp URL, không phải bảo đảm xóa bản cache đã tải. Ảnh đã được browser cache có thể tồn tại hết TTL dù object bị xóa; UI vẫn lấy danh sách ảnh hiện tại từ DB.
- Cấu hình visibility chỉ phục vụ chọn URL, không cache quyền user hay danh sách ảnh. `ORDER_PHOTO_URL_MODE=auto` (mặc định khi không đặt biến) tự chọn theo bucket. Muốn quay về private: deploy `ORDER_PHOTO_URL_MODE=signed` trước, xác nhận gallery trả signed URL rồi đổi bucket private. Chế độ này bỏ qua metadata cache; chỉ đổi bucket có thể khiến request nhận public URL cũ qua stale-while-revalidate. Thay đổi này không thu hồi bản ảnh browser/CDN đã cache.
- Shared Pooler: các truy vấn payment, notification và lịch sử cleanup chỉ lấy field dùng cho kết quả; mutation bỏ kết quả chỉ trả `id`. Layout và actor chia sẻ Auth.js trong một RSC render; actor vẫn đọc quyền hiện tại từ DB. Các transaction/lock, điều kiện chọn bản ghi, phân trang và luật nghiệp vụ giữ nguyên.
- Kiểm chứng ngày 20/09/2026: cả hai project trong `.env`/`.env.product` có `photos.public=true`. Đọc lặp một ảnh nhỏ mỗi project qua URL public trả HTTP 200, `cf-cache-status: MISS` rồi `HIT`, `cache-control: public, max-age=3600`. Đây là kiểm tra CDN, chưa phải đo mức giảm egress của app sau deploy.
- Sau deploy: mở cùng ảnh ở hai phiên, kiểm tra URL ổn định và header `cf-cache-status`; thử thumbnail, xem ảnh gốc, upload/xóa, tracking còn hạn/thu hồi và các màn hình payment/notification/cleanup. So sánh Storage, Shared Pooler và Cached Egress riêng qua 3–7 ngày có tải tương đương, loại các đợt backup khỏi kết luận. Cache trình duyệt tránh hẳn request nên không tăng chỉ số Cached Egress.

Tham khảo: [Storage CDN](https://supabase.com/docs/guides/storage/cdn/fundamentals), [Smart CDN và signed URL](https://supabase.com/docs/guides/storage/cdn/smart-cdn). Cached Egress chỉ phát sinh khi request thực sự được phục vụ từ cache; không thể chuyển quota Shared Pooler sang CDN chỉ bằng đổi DB client.

### Độ ổn định trên mobile — cập nhật 20/09/2026

- Chọn file: chụp lại danh sách file và reset input trước xử lý để có thể chọn lại cùng ảnh; khóa lượt đang chạy ngay cả khi hai sự kiện tới trước khi React render. Kiểm tra giới hạn 10 ảnh trước khi nén. Input camera nằm trong component, không tạo thêm DOM/listener sau mỗi lần mở/hủy camera.
- Tài nguyên: nén thumbnail tuần tự, upload tối đa 2 ảnh đồng thời; khi có lỗi, đợi các request trong nhóm kết thúc rồi mới discard. Giải phóng bitmap/canvas sau nén. Timeout `toBlob` không khởi chạy thêm encoder Base64; các nhánh fallback còn lại giữ nguyên chất lượng/giới hạn ảnh hiện tại.
- Thumbnail là tùy chọn: lỗi ticket/upload/xác minh preview không làm hỏng ảnh chính đã được xác minh. Finalize chỉ lưu metadata thumbnail hợp lệ; dọn companion không được dùng theo best effort sau commit, kiểm tra lại DB dưới khóa để bảo vệ ảnh đã lưu. Lỗi Storage có thể để lại companion tạm; không coi best effort là bảo đảm đã xóa.
- Không tự lặp lại finalize sau khi mất phản hồi. UI báo trạng thái chưa rõ và hướng dẫn kiểm tra đơn trước khi gửi lại; finalize cùng storage key không tạo thêm ảnh hoặc audit upload khi không có bản ghi mới. Đây không phải cơ chế khôi phục upload sau khi hệ điều hành đóng app.
- Gallery giữ ID của ảnh được chọn xóa, không dùng vị trí danh sách có thể thay đổi. Preview lỗi dùng biểu tượng có thể bấm mở ảnh chính. Camera không phát ảnh chụp ra sau khi modal đã đóng và không mở lại stream chỉ vì callback cha đổi identity.
- Sau online hoặc khôi phục trang từ back/forward cache, yêu cầu đồng bộ snapshot có debounce; trì hoãn nếu form đang sửa hoặc upload ảnh đang chạy. Không tạo vòng polling mới. Form chứng từ công khai chặn submit trùng và không báo upload thất bại chỉ vì refresh sau commit lỗi.

Kiểm tra trình duyệt có thể chạy lại bằng `node scripts/mobile-smoke.mjs` khi môi trường test đã cài Playwright cùng Chromium/WebKit. Nếu Playwright nằm ngoài repo, đặt `PLAYWRIGHT_MODULE_PATH` tới file `index.mjs` của package; có thể đặt `PLAYWRIGHT_BROWSERS_PATH` tới thư mục chứa browser. Script dùng Vite hiện có, không đọc `.env`, stub API nghiệp vụ và chặn request ngoài localhost. Không cần thêm dependency production.

Smoke test đã kiểm tra 26 ca trên Chromium cấu hình Pixel 7 và WebKit cấu hình iPhone 13, gồm encode/decode ảnh thật, chọn lại file, gửi trùng, giới hạn batch, trạng thái dirty, danh sách ảnh thay đổi, resume khi đang sửa và đóng camera khi encode còn chờ. Camera và API nghiệp vụ dùng test doubles; đây không phải chứng nhận thiết bị thật.

Trước khi xác nhận rollout trên Android Chrome và iPhone Safari/PWA, thử trên staging với tài khoản test: chụp JPEG/HEIC nhiều lần; chọn 1/5/10 ảnh; hủy camera; tắt/bật mạng lúc upload và finalize; khóa màn hình/chuyển app rồi quay lại; gửi chứng từ và duyệt theo quyền thật. Xác minh số ảnh/audit/trạng thái đơn từ server, không chỉ thông báo UI. Chưa kiểm chứng camera/HEIC native, áp lực RAM thực tế, hệ điều hành đóng tiến trình hoặc độ tin cậy mạng di động ngoài hiện trường.

Tham khảo hành vi browser: [toBlob](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob), [pageshow](https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event), [cancel của file input](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/cancel_event).

Push dùng inbox/outbox bền vững. Áp [SQL Push](notification/supabase-web-push-cron.sql) sau khi điền đúng URL/secret: drain mỗi 5 phút, cleanup hằng ngày. Kiểm tra Vault đã có secret trước khi chạy lại script. Maintenance dùng [SQL Storage](storageManagement/storage-management-supabase-cron.sql). Kiểm tra lịch, HTTP response và worker health; code có endpoint không chứng minh scheduler đã được cấu hình.

## 4. Triển khai, sao lưu và quay lui

1. Chốt commit, Vercel project/domain, Supabase project, cấu hình và người triển khai. Đối chiếu production thực tế; tài liệu này chưa xác nhận dashboard dịch vụ.
2. Trên môi trường thử, chạy `npm run ci` và thử các luồng chính. Lệnh này gồm lint, boundary, typecheck, schema validation, test và build.
3. Sao lưu database **và nội dung object Storage riêng**. Lưu danh mục cấu hình, Cron/Vault, bucket/policy và phiên bản code; thử khôi phục trên project riêng.
4. Review/thử migration trên bản sao dữ liệu. Chạy `npm run db:deploy` với kết nối production đã đối chiếu, rồi deploy code tương thích qua Vercel. Build không tự chạy migration; không thay migration bằng `db push`.
5. Kiểm tra đăng nhập, quyền, tạo/cập nhật đơn, ảnh, tracking và thông báo; lưu deployment ID, log và kết quả.

Nếu lỗi code, quay về deployment ổn định còn tương thích schema. Quay lui code không hoàn tác migration hay cấu hình dịch vụ; nếu schema không tương thích, cần bản vá hoặc restore đã thử. Khi đổi domain, cập nhật origin, Turnstile, URL worker/webhook và kiểm tra thiết bị Push. Khi cleanup có vấn đề, tắt cờ và dừng job; dữ liệu đã xóa cần backup để phục hồi.

### Triển khai quyền Hủy và Mở lại đơn

- **Xem:** `order:view:detail` vẫn là quyền vào chi tiết; `order:view:entire` cho phạm vi toàn bộ. Sửa truy vấn để phạm vi toàn bộ không bị nhánh hàng chờ giao giới hạn. Ở danh sách, chọn **Bộ lọc nâng cao → Trạng thái đơn → Huỷ đơn**; xóa bộ lọc SLA nếu đang dùng. Đơn hủy không thuộc nhóm **Cần thao tác**.
- **Hủy:** cần `order:cancel` và nằm trong phạm vi. Quyền cập nhật trạng thái giao hàng không cấp quyền hủy. Đơn đã giao không hủy được. **Mở lại:** cần `order:reopen` trong phạm vi tạo/toàn bộ, hoặc `order:create` và chính mình là người tạo. Quyền xem toàn bộ hoặc sửa thông tin, đứng riêng, không cấp quyền mở lại. Không đổi luồng thanh toán, thông báo hay lịch sử hiện có.
- **Trước khi deploy app:** người triển khai rà role tùy chỉnh và các trường hợp từng hủy/mở lại nhờ quyền cũ; chỉ cấp thêm quyền cho nhóm được chủ nghiệp vụ duyệt. Sau khi kiểm đúng DB và backup theo mục 4, chạy `npm run db:deploy` để áp [migration quyền Hủy/Mở lại](../prisma/migrations/20261219160000_add_order_cancel_reopen_grants/migration.sql). Migration chỉ cấp mặc định cho `admin` và `coordinator`, giữ các grant khác và tăng phiên bản phân quyền khi thêm grant. Không chạy seed trên production, không cần biến môi trường/bucket mới.
- **Sau deploy, người vận hành/QA trên staging:** reload và đăng nhập lại nếu app yêu cầu làm mới quyền. Với Admin và Điều phối, tìm đơn hủy chưa phân công hoặc được giao cho tài khoản khác, mở chi tiết, mở lại → `CREATED`, kiểm lịch sử và trạng thái thanh toán. Với Giao hàng, thử hủy đơn mình nhận → bị từ chối ở cả UI và server; thử giao/hoàn tất và hủy nhận → không đổi. Với Kế toán, kiểm chỉ xem được; Sales chỉ mở lại đơn do mình tạo.
- **Quay lui:** ưu tiên bản vá giữ kiểm tra quyền mới. Quay app về bản trước sẽ tái cấp khả năng hủy qua quyền cập nhật trạng thái và khả năng mở lại qua quyền xem toàn bộ; không rollback thẳng nếu chưa có biện pháp tạm ngăn các thao tác đó được chủ nghiệp vụ duyệt. Không xóa bản ghi quyền hay hoàn tác lịch sử đơn khi lùi app.

### Runbook production-receipts

**Code và ảnh hưởng.** [Storage adapter](../src/modules/orders/server/productionReceiptStorage.ts) kiểm bucket trước khi giữ lượt tải và kiểm lại khi xác minh ảnh. App cấp lượt upload có chữ ký cho đúng object, không cho ghi đè và không cấp URL đọc ảnh nhập kho. [Command nhập kho](../src/modules/orders/application/commands/production/receipt/commands.ts) trả lỗi riêng cho Storage/DB chưa sẵn sàng; [client upload](../src/modules/orders/client/uploadProductionReceipt.ts) giữ lượt đang chờ ở các lỗi có thể xác minh lại. Khi còn lượt này, bấm **Kiểm lại ảnh** thay vì gửi lại file.

#### Trước khi deploy

**Đường dẫn ảnh nhập kho:** trong bucket `production-receipts`, mỗi đơn chỉ có một thư mục: `<orderId>/GOODS-<evidenceId>` hoặc `<orderId>/DELIVERY_NOTE-<evidenceId>`. Mã hồ sơ, vòng và người tải vẫn được đối chiếu trong DB. Không có migration hay bước cấu hình bổ sung do đổi đường dẫn. Ảnh thử theo đường dẫn cũ không được chuyển hoặc dọn bởi luồng mới; dùng lượt tải mới để thử lại. Nếu quay về bản cũ, bản đó không tìm được ảnh theo đường dẫn mới.

1. **Người triển khai — mỗi môi trường.** Đối chiếu đúng project của `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` và `SUPABASE_SERVICE_ROLE_KEY`; key cuối chỉ ở server. Kiểm `DATABASE_URL` và `DIRECT_URL` trỏ vào đúng DB của môi trường. Thử trên staging cô lập trước khi mở cho người dùng thật.
2. **Quản trị Supabase — làm tay một lần cho mỗi project, kiểm lại khi rollout.** Migration không tạo bucket. Trong Dashboard của project đích, vào **Storage → Buckets**: nếu chưa có thì chọn **New bucket**; nếu đã có thì mở menu **Edit bucket** để kiểm hoặc sửa, không tạo lại.[1][2]
   - **Tên/ID:** `production-receipts` (bucket file chuẩn `STANDARD`); **Private** (`public=false`, không bật **Public bucket**).
   - **Dung lượng và MIME:** không cần cấu hình riêng để app hoạt động. App chỉ nhận JPEG, PNG, WebP tối đa 5 MiB và kiểm lại file thật sau upload. Có thể giữ hoặc đặt giới hạn riêng để Storage chặn ngay khi nhận file; nếu đặt giới hạn nhỏ hơn, app áp dụng số nhỏ hơn. Nếu bật lọc MIME trên Storage, cần cho phép các định dạng app nhận.[2][3]
   - **Policy:** không mở quyền trực tiếp cho phiên `anon`/`authenticated`. Rà policy `storage.objects` và `storage.buckets` hiện có để rule dùng chung không vô tình áp vào bucket này. Luồng upload dùng lượt có chữ ký từ server, không cần cấp quyền rộng cho client.
3. **Người triển khai — trước code cần schema mới.** Sau khi backup và xác nhận đúng DB, dùng quy trình migration ở mục 4: chạy `npm run db:deploy` khi được duyệt để áp [migration `20261207093000_add_production_receipt_evidence`](../prisma/migrations/20261207093000_add_production_receipt_evidence/migration.sql) cùng các migration tiền đề. Dùng `npx prisma migrate status` để xác nhận không còn migration cần thiết đang chờ, kiểm role kết nối Prisma có quyền với `public.production_receipt_evidence`, rồi deploy app. Không cấp quyền bảng cho client để xử lý lỗi deploy.

#### Kiểm sau deploy

1. **Kho/QA — trên đơn thử ở trạng thái Đang kéo hàng.** Dùng tài khoản Kho có quyền trên đơn. Tải lên hai file JPEG/PNG hợp lệ, khác nhau, dưới 5 MiB (hoặc dưới giới hạn Storage nếu thấp hơn): một vào **Ảnh hàng hóa** và một vào **Ảnh phiếu giao hàng**. Cả hai phải hiện **Đã xác minh**. Có một ảnh thì chưa xác nhận được.
2. Bấm **Xác nhận nhập kho**. Sau tải lại, hồ sơ phải ở `WAREHOUSE_RECEIVED`. Trên đơn thử riêng, dùng cùng một file cho cả hai loại: server phải từ chối xác nhận và không đổi trạng thái. Kiểm phiên thường không thể truy cập trực tiếp ảnh private, ảnh không xuất hiện trên tracking công khai. Ghi môi trường, deployment ID và kết quả; không lưu URL có chữ ký hoặc dữ liệu ảnh khách trong log bàn giao.

**Chẩn đoán:** Khi UI báo kho ảnh chưa cấu hình, tìm `Production receipt operation failed` trong log server của deployment và đọc `operation` + `reason`. `issue` là lúc xin lượt tải; `finalize` là lúc xác minh ảnh.

| Mã UI/backend | Dấu hiệu trong log | Người vận hành kiểm gì |
|---|---|---|
| `RECEIPT_STORAGE_NOT_READY` | `RECEIPT_BUCKET_MISSING` | Đối chiếu đúng project; tạo bucket nếu chưa có. |
| `RECEIPT_STORAGE_NOT_READY` | `RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED` | Kiểm đúng ID, loại bucket file chuẩn và Private; không chuyển bucket sang Public. Không cần đổi cấu hình dung lượng hay MIME để xử lý mã lỗi này. |
| `RECEIPT_DATABASE_NOT_READY` | `42P01` (thiếu bảng/quan hệ), `42501` (thiếu quyền) | Kiểm migration và role Prisma ở đúng DB đích; không mở quyền client. |

**Quay lui.** Nếu lỗi chặn rollout, dừng mở luồng và quay lại bản app ổn định tương thích schema. Nếu đã bật cleanup riêng cho ảnh nhập kho, đặt `PRODUCTION_RECEIPT_CLEANUP_ENABLED=false` theo quy trình triển khai. Giữ bucket ở Private, giữ bảng và ảnh đã ghi để đối soát; rollback app không xóa migration hay ảnh và không tự lùi trạng thái đơn. Không drop bảng/bucket để xử lý lỗi cấu hình.

**Kiểm offline từ repo root:**

```sh
DOTENV_CONFIG_PATH=/dev/null npm test -- \
  src/modules/orders/application/commands/production/receipt/storage.test.ts \
  src/modules/orders/application/commands/production/receipt/commands.test.ts
```

Các test dùng fixture giả lập, không xác nhận dashboard, policy hay deploy thật. Chỉ xác nhận môi trường đích sau khi đã chạy các bước kiểm sau deploy ở trên.

## 5. Payment — chỉ dành cho kỹ thuật

Module `src/modules/payments` hỗ trợ payOS và phương án SePay. Trạng thái thanh toán tách biệt trạng thái giao hàng. Có QR/payment request, webhook, chứng từ, kiểm tra thủ công, đối soát và worker; không suy ra tính năng đã bật từ việc có mã nguồn.

- Cấu hình provider và khóa theo [hướng dẫn triển khai payment](payments/deploy-instructions.md). Chọn một provider, dùng kênh riêng mỗi môi trường; không đổi prefix payOS sau khi phát hành request.
- Lần triển khai mới: các cờ feature/request/ingest/auto/public QR/public Realtime/evidence tắt, `PAYMENT_SHADOW_MODE=true`. Các cờ cụ thể theo `src/modules/payments/config.ts` và `.env.example`.
- Worker dùng `PAYMENT_WORKER_SECRET` khớp Vault; lịch/endpoint tại [SQL payment](payments/supabase-payment-cron.sql). Kiểm tra `/api/internal/payments/health` và webhook `/api/webhooks/payments/payos` theo cấu hình.
- Auto-confirm cần đồng thời feature + ingest bật, `PAYMENT_AUTO_APPROVAL_ENABLED=true`, `PaymentSettings.autoApprovalEnabled=true`, shadow tắt và thỏa điều kiện nghiệp vụ. Shadow/giao dịch khớp chưa tự đồng nghĩa `PAID`.
- Trước khi bật, thử chữ ký sai, webhook lặp, sai/thiếu/thừa tiền, duyệt/từ chối và đối soát trên môi trường phù hợp. Lưu kết quả riêng trong hồ sơ kỹ thuật.
- Backup cả evidence và dữ liệu giao dịch. Khi nghi tự xác nhận sai, tắt auto-approval và redeploy, giữ dữ liệu/audit để kiểm tra. Ràng buộc lưu giữ/xóa đơn xem [ADR dữ liệu tài chính](payments/adr/0003-financial-retention-and-order-deletion.md).

## 6. Chẩn đoán

- Đăng nhập lỗi: active/role, origin, Turnstile và auth secret.
- Không đọc/ghi DB: kết nối đúng project, migration status, log deployment.
- Ảnh lỗi: visibility bucket, service-role, public/signed URL và finalize.
- Riêng lỗi kho ảnh nhập kho: tra bảng mã lỗi trong [runbook `production-receipts`](#runbook-production-receipts).
- Realtime/Push lỗi: JWT/policy, quyền thiết bị, VAPID, queue và lịch worker. Không đổi VAPID tùy tiện vì thiết bị có thể phải đăng ký lại.
- Worker trả 401: Bearer secret trên app và Vault; lỗi kết nối: URL/domain và lớp bảo vệ deployment.
- Xung đột đơn: tải dữ liệu mới; không sửa thẳng DB để né `version`.

## Sources

[1] https://supabase.com/docs/guides/storage/buckets/creating-buckets — Supabase Docs — Creating buckets
[2] https://supabase.com/kb/troubleshooting/upload-file-size-restrictions-Y4wQLT — Supabase Knowledge Base — Upload file size restrictions
[3] https://supabase.com/docs/guides/storage/uploads/file-limits — Supabase Docs — Storage upload limits
