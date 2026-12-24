import "server-only";
import type { HelpArticle, HelpSection } from "./types";
import type { HelpAudience } from "./audience.server";

type Section = HelpSection & { audience?: HelpAudience };
type Article = Omit<HelpArticle, "sections" | "links"> & {
  audience: HelpAudience;
  sections: readonly Section[];
  links?: readonly { label: string; href: string; audience: HelpAudience }[];
};

/** Editorial content checked against the sources in docs/help-guide-plan.md.
 * Keep the full catalog server-only; even headings and search are filtered.
 * 
 */
export const HELP_ARTICLES: readonly Article[] = [
  {
    slug: "bat-dau", category: "start", audience: "common", title: "Bắt đầu với tài khoản của bạn",
    summary: "Tìm chức năng cần dùng và hiểu vì sao mỗi tài khoản có giao diện khác nhau.",
    sections: [
      {
        id: "navigation",
        title: "Tìm chức năng",
        steps: [
          "Trên máy tính, dùng menu điều hướng. Trên điện thoại, mở nút menu để chọn màn hình.",
          "Trong **Dashboard**, chọn **Tổng quan** để xem báo cáo hoặc **Công việc của tôi** để xem danh sách riêng. Nếu tài khoản chỉ có quyền xem việc, danh sách mở thẳng. **Giám sát** là màn riêng và chỉ xuất hiện khi có quyền.",
          "Trong **Công việc của tôi**, dùng bốn thẻ **Cần xử lý**, **Quá hạn**, **Chờ phối hợp** và **Đã làm hôm nay** để đổi nhóm. **Quá hạn** chỉ hiện phần việc cần xử lý đã quá hạn. Khi chọn thẻ, mã đang tìm được giữ lại và danh sách về trang đầu. Dùng ô tìm mã hoặc mở **Lọc** để chọn công đoạn và mức hạn; dòng **Đang lọc** cho biết điều kiện đã áp dụng.",
          "Chọn mã đơn để xem chi tiết; ở nhóm **Cần xử lý**, chọn hành động kế tiếp (ví dụ **Kiểm tra hàng**, **Nhập kho** hoặc **Bắt đầu giao**) để mở thẳng công đoạn được phép. **Đã làm hôm nay** đếm số đơn bạn đã xử lý theo giờ Việt Nam và hiển thị thao tác gần nhất của bạn trên mỗi đơn.",
          "Mở **Hướng dẫn sử dụng** và tìm theo việc cần làm, ví dụ: nhận đơn, ảnh giao hàng hoặc thông báo.",
          "Chọn một bài, đọc điều kiện hoặc khung lưu ý trước rồi làm theo các bước. Nếu bài có liên kết chức năng ở cuối, dùng liên kết đó để mở màn hình tương ứng."]
      },
      {
        id: "access",
        title: "Quyền của bạn quyết định nội dung",
        paragraphs: [
          "Các bài và từng phần trong bài được chọn theo nhóm quyền hiện tại của tài khoản. Hai người cùng công việc vẫn có thể thấy chức năng khác nhau nếu được cấp quyền khác nhau.",
          "Một hướng dẫn xuất hiện có nghĩa là thao tác có thể áp dụng trong phạm vi quyền của bạn. Trên từng đơn, app còn kiểm tra người tạo, người giao, trạng thái và dữ liệu bắt buộc.",
          "Sau khi quản trị thay đổi quyền, tải lại trang hướng dẫn để xem nội dung mới. Nếu không thấy chức năng cần dùng, liên hệ người quản trị để kiểm tra nhóm quyền."
        ]
      },
    ],
  },
  {
    slug: "tim-don",
    category: "orders",
    audience: "orders",
    title: "Tìm đơn và hiểu phạm vi được xem",
    summary: "Dùng danh sách và bộ lọc để tìm đúng đơn trong phạm vi tài khoản.",
    sections: [
      {
        id: "find",
        title: "Tìm trong danh sách",
        steps: [
          "Mở **Danh sách đơn hàng** từ menu.",
          "Nhập mã đơn hoặc tên khách hàng vào ô tìm kiếm; kiểm tra các bộ lọc ngày, trạng thái và phạm vi đang chọn.",
          "Nếu không tìm thấy, bỏ bớt bộ lọc và thử lại với mã đơn chính xác."
        ]
      },
      {
        id: "scope",
        title: "Vì sao danh sách khác nhau?",
        paragraphs: [
          "**Danh sách đơn hàng** chỉ gồm các đơn bạn được phép xem. Tùy quyền, danh sách có thể gồm đơn do bạn tạo, đơn giao cho bạn, đơn chưa phân công, đơn sản xuất phụ trách hoặc toàn bộ đơn.",
          "Quyền xem danh sách và quyền mở chi tiết được kiểm tra riêng. Đơn chưa được phân công có thể xuất hiện để nhận giao nhưng chưa mở được chi tiết."
        ]
      },
      {
        id: "detail",
        title: "Đọc chi tiết đơn",
        audience: "detail",
        steps: [
          "**Mở đơn** từ danh sách.",
          "Đối chiếu mã đơn, khách hàng và thông tin đang hiển thị trước khi thao tác. Các phần thanh toán, ảnh và hành động có thể khác nhau theo quyền."
        ]
      },
    ],
    links: [
      {
        label: "Mở danh sách đơn",
        href: "/orders",
        audience: "orders"
      }
    ],
  },
  {
    slug: "trang-thai-don",
    category: "orders",
    audience: "orders",
    title: "Hiểu trạng thái đơn hàng",
    summary: "Đọc tiến độ soạn, giao nhận và phân biệt với tình trạng thanh toán.",
    sections: [
      {
        id: "status",
        title: "Các trạng thái trên đơn",
        paragraphs: [
          "**Đã tạo**: đơn mới được ghi nhận, chờ kiểm tra hàng hoặc bắt đầu soạn.",
          "**Chưa có hàng → Lệnh cắt → Đang cắt / Đang kéo → Đã có hàng**: luồng trạng thái đơn hàng chính thức cho đơn thiếu hàng. Khi lập lệnh cắt, Sales chọn hướng tiếp theo là **Đang cắt** (báo Điều phối) hoặc **Đang kéo** (báo Thu mua). Sales vẫn có thể đổi hướng qua lại trong phần Actions khi đơn còn ở **Lệnh cắt**, **Đang cắt** hoặc **Đang kéo**. Ở nhánh **Đang kéo**, Thu mua xác nhận đã đặt NCC để chuyển sang **Đang kéo**, rồi Kho chụp ít nhất 1 ảnh nhập kho để chuyển thẳng sang **Đã có hàng**.",
          "**Đang soạn**: Điều phối bấm **Bắt đầu soạn** từ **Đã tạo** hoặc **Đã có hàng** (đồng thời đóng hồ sơ đợt cắt đang mở).",
          "**Đã soạn**: đã chuẩn bị xong, sẵn sàng giao nhận (vẫn có đường lùi dự phòng về **Chưa có hàng** để mở đợt lệnh cắt tiếp theo nếu phát hiện thiếu).",
          "**Đang giao**: tài xế được chỉ định đang vận chuyển hàng.",
          "**Đã giao**: đã xác nhận hoàn thành giao nhận. Đơn **Khách lấy** đi thẳng từ **Đã soạn** sang **Đã giao**, bỏ qua **Đang giao**.",
          "**Đã hủy**: đã dừng xử lý; khác với xóa đơn hoặc nút **Huỷ giao hàng** (trả đơn từ **Đang giao** về **Đã soạn**)."
        ]
      },
      {
        id: "payment",
        title: "Trạng thái thanh toán là thông tin riêng",
        audience: "paymentStatus",
        paragraphs: [
          "**Chưa thanh toán**, **Thanh toán sau** và **Công nợ** thể hiện cách theo dõi khoản cần thu. **Tiền mặt** là trạng thái riêng của phương thức tiền mặt.",
          "**Chờ duyệt thanh toán** còn cần kiểm tra; **Đã thanh toán** là kết quả đã được xác nhận. **Đã giao** không tự đồng nghĩa **Đã thanh toán**."
        ]
      },
      {
        id: "actions",
        title: "Trạng thái không phải danh sách nút được phép bấm",
        paragraphs: [
          "Đây là ý nghĩa trạng thái để đọc đơn. Các nút thay đổi chỉ hiện khi quyền, phạm vi đơn và bước hiện tại cho phép. Xem bài thao tác tương ứng nếu được cấp quyền."
        ]
      },
    ],
  },
  {
    slug: "tao-don",
    category: "orders",
    audience: "create",
    title: "Tạo đơn hàng",
    summary: "Nhập chứng từ, khách hàng, cách nhận hàng và thông tin thanh toán ban đầu.",
    sections: [
      {
        id: "create",
        title: "Các bước tạo đơn",
        steps: [
          "Mở trang **Tạo đơn hàng**. Nhập **Số chứng từ (Số BH)** gồm **BH và 3–5 chữ số** (ví dụ BH12345); có thể chỉ nhập phần số, form tự thêm BH. Nhập tên khách hàng.",
          "Chọn **Loại đơn** và hình thức nhận hàng: **Vận chuyển** hoặc **Khách lấy**.",
          "Chọn trạng thái thanh toán phù hợp. **Số tiền cần thanh toán** có thể để trống và bổ sung sau.",
          "Kiểm tra thông tin và ảnh cần thiết theo trạng thái đã chọn, nhập ghi chú rồi bấm **Tạo đơn hàng**.",
          "Đợi kết quả. Nếu báo đơn đã lưu nhưng ảnh lỗi, ghi lại mã đơn và kiểm tra đơn đã tạo. Với giao diện thanh toán cũ, bổ sung ảnh theo bài hướng dẫn; nếu đơn có **Thanh toán chuyển khoản** mà không có nút tải ảnh, báo người phụ trách hỗ trợ. Không tạo đơn mới để thay thế."
        ]
      },
      {
        id: "proof",
        title: "Tạo đơn kèm chứng từ chờ duyệt",
        audience: "createPaymentProof",
        steps: [
          "Trước khi bấm **Tạo đơn hàng**, chọn **Chờ duyệt thanh toán** nếu cần gửi chứng từ cho người duyệt.",
          "Chọn ít nhất một ảnh minh chứng trong form, kiểm tra ảnh và thông tin rồi mới tạo đơn."
        ],
        note: "**Chờ duyệt thanh toán** chưa phải **Đã thanh toán**. App tạo đơn trước, sau đó tải ảnh và gửi duyệt; kiểm tra kết quả của cả hai bước."
      },
      {
        id: "payment",
        title: "Kiểm tra thanh toán khi tạo",
        paragraphs: [
          "Nếu gửi chứng từ khi tạo, tài khoản cần cả quyền tạo đơn và quyền tải ảnh thanh toán. Có quyền tạo đơn không mặc nhiên có quyền gửi chứng từ. Nếu thiếu quyền, nhờ người phụ trách kiểm tra trước khi dùng lựa chọn **Chờ duyệt thanh toán**.",
          "Với đơn chuyển khoản có số tiền, việc có QR/yêu cầu thanh toán còn phụ thuộc cấu hình tài khoản nhận tiền. Đọc thông báo ngay trong form nếu chưa có tài khoản mặc định."
        ]
      },
    ],
    links: [{
      label: "Tạo đơn hàng",
      href: "/orders/create",
      audience: "create"
    }],
  },
  {
    slug: "sua-don",
    category: "orders",
    audience: "basic",
    title: "Sửa thông tin cơ bản",
    summary: "Chỉnh thông tin đơn và kiểm tra ảnh hưởng khi đổi số tiền.",
    sections: [{
      id: "edit",
      noteKind: "warning",
      title: "Chỉnh sửa và lưu",
      steps: [
        "Mở chi tiết đơn thuộc phạm vi của bạn, chọn **Chỉnh sửa** ở phần thông tin cơ bản.",
        "Sửa các trường được cho phép trong form và kiểm tra lại mã đơn, khách hàng, hình thức nhận hàng, số tiền.",
        "**Lưu thay đổi** và đợi thông báo kết quả. Nếu app báo có cập nhật mới, đối chiếu dữ liệu trước khi lưu lại."
      ],
      note: "Không đổi được số tiền khi đơn đang **Huỷ đơn**, **Chờ duyệt thanh toán** hoặc **Đã thanh toán**. Ở các trạng thái cho phép, đổi số tiền có thể thay thế yêu cầu thanh toán; kiểm tra thông tin chuyển khoản mới trước khi gửi khách."
    }],
    links: [{
      label: "Tìm đơn cần sửa",
      href: "/orders",
      audience: "orders"
    }],
  },
  {
    slug: "nhan-don",
    category: "orders",
    audience: "claim",
    title: "Nhận và hủy nhận giao hàng",
    summary: "Nhận đơn chưa phân công và kiểm tra người đang phụ trách.",
    sections: [{
      id: "claim",
      noteKind: "warning",
      title: "Nhận giao hàng",
      steps: [
        "Mở danh sách đơn và tìm đơn chưa có người giao.",
        "Chọn **Nhận giao** đang hiển thị trên đơn; chờ thông báo thành công.",
        "Kiểm tra người giao đã đổi sang tài khoản của bạn trước khi tiếp tục."
      ],
      note: "Nếu người khác vừa nhận đơn, tải lại để xem người phụ trách mới. Không thể đổi người giao khi đơn đang ở trạng thái **Đang giao**."
    },
    {
      id: "unclaim",
      title: "Hủy nhận",
      paragraphs: ["Khi nút **Hủy giao** hiển thị trên đơn mình đang phụ trách, dùng nút đó và kiểm tra lại kết quả. Hủy nhận chỉ thay đổi phân công người giao, khác với **Huỷ đơn**."]
    }],
    links: [{
      label: "Mở danh sách đơn",
      href: "/orders",
      audience: "orders"
    }],
  },
  {
    slug: "dieu-phoi",
    category: "orders",
    audience: "vehicle",
    title: "Cập nhật thông tin vận chuyển",
    summary: "Lưu thông tin xe và các trường điều phối được cấp quyền.",
    sections: [
      {
        id: "vehicle",
        noteKind: "warning",
        title: "Chọn phương tiện",
        steps: [
          "Mở chi tiết đơn, tìm **Thông tin điều phối vận chuyển** trong **Xử lý đơn hàng**.",
          "Chọn thông tin xe phù hợp trong danh sách phương tiện.",
          "**Lưu thông tin** vận chuyển trước khi chuyển trạng thái đơn."
        ],
        note: "Phần điều phối không hiển thị để sửa khi đơn đã giao hoặc đã hủy. Với quyền giao nhận, bạn chỉ sửa xe trên đơn được giao cho mình, trừ khi có quyền mở rộng phạm vi."
      },
      {
        id: "dispatch",
        title: "Địa chỉ và ghi chú điều phối",
        audience: "dispatch",
        steps: [
          "Kiểm tra địa chỉ giao hàng, nhập hoặc sửa địa chỉ và ghi chú điều phối trong các trường đang hiển thị.",
          "Lưu và kiểm tra dữ liệu mới trước khi bàn giao cho người giao hàng."
        ]
      },
      {
        id: "assign",
        title: "Phân công người giao",
        audience: "assign",
        steps: [
          "Chọn người phụ trách trong danh sách người giao của form điều phối.",
          "**Lưu thông tin** vận chuyển và kiểm tra tên người giao sau khi thành công."
        ],
        note: "Danh sách chỉ nhận người đang hoạt động và có quyền giao hàng. Không đổi người giao khi đơn đang **Đang giao**."
      },
    ],
    links: [{ label: "Tìm đơn cần điều phối", href: "/orders", audience: "orders" }],
  },
  {
    slug: "soan-hang",
    category: "orders",
    audience: "prepare",
    title: "Cập nhật tiến độ soạn hàng",
    summary: "Theo dõi việc soạn hàng và trường hợp cần xử lý qua quy trình sản xuất.",
    sections: [{
      id: "prepare",
      title: "Các bước",
      steps: [
        "Mở chi tiết đơn và phần **Xử lý đơn hàng**.",
        "Nếu vừa sửa thông tin vận chuyển, lưu phần đó trước. Nhập **Ghi chú cập nhật đơn hàng** nếu cần.",
        "Trong **Hành động chuyển trạng thái**, chỉ chọn **Đang soạn** hoặc **Đã soạn** khi lựa chọn đó đang được ứng dụng cung cấp cho đơn.",
        "Nếu đơn thiếu hàng, dùng quy trình sản xuất được ứng dụng hiển thị cho tài khoản có quyền. Sau khi lệnh cắt được xác nhận đã cắt, đơn trở về luồng giao hàng hoặc khách tự lấy từ **Đã soạn**.",
        "Không tự chuyển đơn **Chưa có hàng** sang **Đang soạn**. Nếu không thấy bước cần làm, kiểm tra lại trạng thái hoặc nhờ quản trị kiểm tra quyền."
      ],
      note: "Help chỉ giải thích quy trình, không cấp quyền. Các thao tác sản xuất và chứng từ chỉ hiển thị theo quyền, phạm vi và bước hiện tại; nội dung chi tiết chỉ dành cho tài khoản được phép. **Đã soạn** không đồng nghĩa **Đã giao**."
    }],
    links: [{ label: "Mở danh sách đơn", href: "/orders", audience: "orders" }],
  },
  {
    slug: "giao-hang",
    category: "orders",
    audience: "deliver",
    title: "Giao hàng và xác nhận hoàn thành",
    summary: "Phân biệt đơn Vận chuyển và Khách lấy; chuẩn bị đúng ảnh trước khi hoàn thành.",
    sections: [
      {
        id: "conditions",
        title: "Trước khi thao tác",
        paragraphs: [
          "Bạn phải là người giao được chỉ định trên đơn và có quyền chuyển trạng thái giao hàng. Quyền quản lý rộng không thay thế điều kiện người giao.",
          "Lưu các chỉnh sửa thông tin vận chuyển trước khi chọn trạng thái."
        ]
      },
      {
        id: "delivery",
        title: "Đơn Vận chuyển",
        steps: [
          "Khi đơn **Đã soạn**, kiểm tra đủ địa chỉ giao hàng, thông tin xe và người phụ trách giao hàng.",
          "Trong **Ảnh minh chứng**, tải **Ảnh trước khi giao** và đợi ảnh lưu thành công.",
          "Chọn **Bắt đầu giao hàng** để chuyển đơn sang **Đang giao**.",
          "Khách ký ngang trên màn hình và chọn **Xác nhận**. Nhân viên ghi tên người nhận, chụp ảnh sau giao rồi chọn **Hoàn tất giao hàng**. Nếu dùng **Phiếu giấy**, tải ảnh phiếu đã ký và ảnh sau giao.",
          "Từ bước ảnh, **Quay lại** giữ nét ký. Chọn **Ký lại** để xóa và ký mới. Khi mạng lỗi, giữ nguyên màn hình để thử lại."
        ],
        note: "Nếu cần hủy chuyến giao hiện tại để điều phối lại, dùng thao tác **Huỷ giao hàng** để trả đơn từ **Đang giao** về **Đã soạn**."
      },
      {
        id: "pickup",
        title: "Đơn Khách lấy",
        steps: [
          "Khi đơn **Đã soạn**, kiểm tra bạn là người phụ trách trên đơn.",
          "Trong thao tác **Bàn giao cho khách**, tải **Ảnh sau khi giao** và đợi ảnh lưu thành công.",
          "Chọn **Xác nhận đã giao** để hoàn tất bàn giao."
        ],
        note: "**Khách lấy** chuyển thẳng từ **Đã soạn** sang **Đã giao**, không qua bước **Đang giao** và không bắt buộc ảnh biên nhận hay ảnh trước khi giao."
      }
    ],
    links: [{
      label: "Mở đơn cần giao",
      href: "/orders",
      audience: "orders"
    }],
  },
  {
    slug: "anh-giao-hang",
    category: "orders",
    audience: "deliveryPhotos",
    title: "Tải ảnh minh chứng giao hàng",
    summary: "Chọn đúng loại ảnh và đúng thời điểm trong quy trình giao nhận.",
    sections: [{
      id: "photos",
      noteKind: "warning",
      title: "Tải ảnh đúng giai đoạn",
      steps: [
        "**Mở đơn** được giao cho bạn và tìm nhóm ảnh cần bổ sung.",
        "Ảnh trước khi giao: tải lúc **Đã soạn** (đơn Vận chuyển). Ảnh sau khi giao và Ảnh phiếu giao hàng + chữ ký: tải lúc **Đang giao** (đơn Vận chuyển). Với **Khách lấy**: tải ảnh sau khi giao trực tiếp lúc đơn **Đã soạn**.",
        "Chọn ảnh theo bộ chọn ảnh trên màn hình, đợi tải xong và kiểm tra ảnh đã xuất hiện trong đúng nhóm."
      ],
      note: "Ảnh giao hàng bị khóa sau khi **Đã giao**. Nếu tải lỗi, kiểm tra ảnh đã lưu trước khi chọn lại. Ảnh xác nhận thanh toán là nhóm riêng, không thay thế ảnh giao hàng hoặc biên nhận."
    }],
    links: [{ label: "Mở danh sách đơn", href: "/orders", audience: "orders" }],
  },
  {
    slug: "huy-don",
    category: "orders",
    audience: "cancel",
    title: "Hủy đơn hàng",
    summary: "Dừng xử lý một đơn bằng trạng thái Đã hủy.",
    sections: [{
      id: "cancel",
      noteKind: "warning",
      title: "Hủy đơn",
      steps: [
        "Mở đúng đơn, kiểm tra mã đơn và trạng thái hiện tại.",
        "Chọn thao tác **Hủy đơn**, nhập lý do vào ghi chú cập nhật (nếu có) và xác nhận.",
        "Kiểm tra trạng thái đã đổi thành **Đã hủy**."
      ],
      note: "Hủy đơn đóng yêu cầu thanh toán và hồ sơ sản xuất đang hoạt động. Thao tác này không phải hoàn tiền ngân hàng. Đơn đã **Đã giao** không có bước chuyển sang **Đã hủy**."
    }],
  },
  {
    slug: "mo-lai-don",
    category: "orders",
    audience: "reopen",
    title: "Mở lại đơn đã hủy",
    summary: "Tiếp tục xử lý từ Đã tạo và kiểm tra lại thanh toán.",
    sections: [{
      id: "reopen",
      title: "Mở lại",
      steps: [
        "Ở **Đơn hàng**, mở **Bộ lọc nâng cao** → chọn trạng thái **Huỷ đơn** và áp dụng. Có thể tìm thêm theo mã đơn.",
        "Mở chi tiết đơn, vào **Thao tác đơn hàng** (hoặc **Thao tác khác**) và chọn **Mở lại đơn** để đưa đơn về **Đã tạo đơn**.",
        "Kiểm tra lại thông tin giao nhận và thanh toán trước khi tiếp tục soạn hàng."
      ],
      note: "**Tiền mặt** và **Đã thanh toán** được giữ nguyên khi mở lại. Các trạng thái thanh toán khác trở về **Chưa thanh toán**; app có thể tạo lại yêu cầu thanh toán nếu đủ điều kiện."
    }],
  },
  {
    slug: "xoa-don",
    category: "orders",
    audience: "deleteOrder",
    title: "Xóa đơn hàng",
    summary: "Kiểm tra kỹ trước thao tác xóa vĩnh viễn.",
    sections: [{
      id: "delete",
      noteKind: "warning",
      title: "Xác nhận đúng đơn",
      steps: [
        "**Mở đơn** cần xóa và kiểm tra mã đơn, khách hàng.",
        "Chọn thao tác xóa, đọc nội dung xác nhận rồi chỉ xác nhận **Xóa đơn hàng** khi chắc chắn.",
        "Kiểm tra kết quả sau thao tác."
      ],
      note: "Xóa đơn là **xóa vĩnh viễn**, không có thùng rác để khôi phục trong app. Lịch sử trạng thái, dữ liệu ảnh và link tra cứu gắn với đơn cũng bị xóa; thông báo cũ có thể vẫn còn. Nếu chỉ dừng xử lý, xem hướng dẫn hủy đơn khi bạn có quyền."
    }],
  },
  {
    slug: "xem-thanh-toan",
    category: "payments",
    audience: "payment",
    title: "Đọc thông tin thanh toán chuyển khoản",
    summary: "Phân biệt thông tin chuyển khoản, giao dịch, chứng từ và kết quả thanh toán.",
    sections: [
      {
        id: "read",
        title: "Đối chiếu thông tin",
        steps: [
          "Mở chi tiết đơn, tìm **Thanh toán chuyển khoản** trong **Xử lý đơn hàng**.",
          "Đối chiếu số tiền cần thanh toán, trạng thái, mã thanh toán và tài khoản nhận.",
          "Xem giao dịch, ảnh và lý do cần kiểm tra ở các phần tài khoản của bạn được phép xem."
        ],
        note: "Ảnh chuyển khoản hoặc trạng thái **Chờ duyệt thanh toán** chưa phải xác nhận **Đã thanh toán**. Phần thanh toán có thể dùng giao diện cũ nếu đơn chưa có yêu cầu chuyển khoản."
      },
      {
        id: "retry",
        title: "Khi yêu cầu QR thất bại",
        audience: "retryQr",
        steps: [
          "Đọc lỗi tại **Yêu cầu QR**.",
          "Nếu nút **Thử tạo lại QR** xuất hiện, bấm một lần rồi đợi kết quả.",
          "Nếu không có nút hoặc vẫn lỗi, gửi mã đơn và thông báo lỗi cho người quản trị."
        ],
        note: "Không yêu cầu khách chuyển khoản lần nữa chỉ vì QR hoặc trạng thái cập nhật chậm; kiểm tra giao dịch đã phát sinh trước."
      }
    ],
  },
  {
    slug: "cap-nhat-thanh-toan",
    category: "payments",
    audience: "paymentUpdate",
    title: "Cập nhật thanh toán trên giao diện cũ",
    summary: "Dùng khi đơn hiển thị bộ chọn trạng thái thanh toán và nút lưu.",
    sections: [{
      id: "legacy",
      title: "Đơn chưa có yêu cầu chuyển khoản",
      steps: [
        "**Mở đơn** do bạn tạo. Nếu phần thanh toán có bộ chọn trạng thái, chọn giá trị đang được cho phép.",
        "Nếu chọn **Chờ duyệt thanh toán**, nhóm **Ảnh thanh toán** xuất hiện. Tải ảnh xác nhận vào nhóm này và đợi ảnh lưu thành công.",
        "Bấm **Lưu trạng thái thanh toán**, rồi kiểm tra thông báo kết quả và trạng thái mới. Tải ảnh riêng không tự gửi duyệt."
      ],
      note: "Chỉ người tạo đơn có quyền cập nhật mới dùng bộ chọn này. Giao diện có thể liệt kê lựa chọn mà trạng thái hiện tại chưa cho phép; ví dụ **Tiền mặt** không chuyển thẳng sang **Chờ duyệt thanh toán**. Nếu bị từ chối, kiểm tra trạng thái hiện tại và đọc lỗi. Nếu thấy **Thanh toán chuyển khoản** với mã thanh toán, dùng luồng mới. **Đã thanh toán** không có bước chỉnh trạng thái tiếp theo."
    }],
  },
  {
    slug: "anh-thanh-toan",
    category: "payments",
    audience: "paymentPhotos",
    title: "Bổ sung ảnh xác nhận thanh toán",
    summary: "Lưu chứng từ vào đúng nhóm để người phụ trách kiểm tra.",
    sections: [{
      id: "evidence",
      noteKind: "limitation",
      title: "Bổ sung chứng từ",
      steps: [
        "**Mở đơn** do bạn tạo đang dùng giao diện thanh toán cũ. Chọn **Chờ duyệt thanh toán** trong bộ chọn để nhóm **Ảnh thanh toán** hiển thị; chưa bấm lưu cho đến khi ảnh tải xong.",
        "Chọn ảnh rõ số tiền, thời điểm và thông tin giao dịch; tải lên bằng bộ chọn của nhóm ảnh đó.",
        "Đợi ảnh xuất hiện. Việc tải ảnh ở nhóm này không tự chuyển đơn sang chờ duyệt; chọn trạng thái và lưu riêng nếu cần gửi duyệt."
      ],
      note: "Với đơn có **Thanh toán chuyển khoản**, màn hình chi tiết hiện không có bộ tải ảnh nhân viên như giao diện cũ. **Đã thanh toán** sẽ khóa thêm ảnh thanh toán. Khi đang chờ duyệt hoặc đã thanh toán, app không cho xóa ảnh xác nhận cuối cùng. Quyền thêm ảnh không đồng nghĩa quyền duyệt thanh toán."
    }],
  },
  {
    slug: "duyet-thanh-toan",
    category: "payments",
    audience: "approve",
    title: "Duyệt hoặc từ chối thanh toán",
    summary: "Kiểm tra chứng từ và giao dịch trước khi quyết định.",
    sections: [
      {
        id: "new",
        title: "Đơn có Thanh toán chuyển khoản",
        steps: [
          "**Mở đơn** đang **Chờ duyệt thanh toán** và kiểm tra số tiền cần thu cùng **Lý do cần kiểm tra**.",
          "Kiểm tra dữ liệu được hiển thị theo quyền xem giao dịch và chứng từ của bạn; nếu thiếu dữ liệu để xác minh, nhờ quản trị kiểm tra quyền trước khi duyệt. Chọn giao dịch liên quan chưa phân bổ nếu có; xem lại **Tổng giao dịch đã chọn**.",
          "Nhập ghi chú khi số tiền không khớp hoặc khi duyệt chỉ dựa trên ảnh xác nhận. Cần có giao dịch ngân hàng hoặc ảnh xác nhận để duyệt.",
          "Chọn **Xác nhận đã thanh toán** khi đã kiểm tra đủ. Nếu từ chối, nhập lý do rồi chọn **Từ chối thanh toán**.",
          "Đợi kết quả và kiểm tra trạng thái mới. Nếu dữ liệu vừa thay đổi, tải lại trước khi quyết định tiếp."
        ]
      },
      {
        id: "legacy",
        title: "Đơn dùng giao diện thanh toán cũ",
        steps: [
          "Kiểm tra ảnh thanh toán của đơn đang **Chờ duyệt thanh toán**.",
          "Nhập **Ghi chú duyệt**, chọn **Duyệt thanh toán** hoặc **Từ chối**.",
          "Kiểm tra kết quả: duyệt thành công chuyển **Đã thanh toán**; từ chối chuyển **Chưa thanh toán**."
        ],
        note: "Không dùng cách duyệt cũ cho đơn có yêu cầu chuyển khoản mới. App tự chọn giao diện theo dữ liệu đơn."
      },
    ],
  },
  {
    slug: "kiem-tra-giao-dich",
    category: "payments",
    audience: "review",
    title: "Kiểm tra giao dịch cần xử lý",
    summary: "Đọc danh sách đối soát và các trường hợp chưa khớp đơn.",
    sections: [
      {
        id: "review",
        title: "Đọc danh sách",
        steps: [
          "Mở **Đối soát thanh toán** từ menu.",
          "Đọc lý do cần kiểm tra, số tiền, thời gian, tài khoản nhận, tham chiếu và nội dung giao dịch.",
          "Nếu có **Mở đơn**, dùng liên kết đó để xem đơn trong phạm vi được phép. Giao dịch chưa liên kết cần người có quyền xử lý."
        ],
        note: "Nếu có mục Webhook chưa xử lý được, gửi thông tin lỗi cho người quản trị. Không kết luận khách chưa trả tiền chỉ vì dữ liệu chưa xử lý xong."
      },
      {
        id: "link",
        title: "Liên kết với đơn",
        audience: "linkPayment",
        steps: [
          "Ở trường hợp chưa có đơn liên kết, nhập mã đơn và **Ghi chú liên kết**.",
          "Chọn **Liên kết với đơn** rồi đợi kết quả.",
          "**Mở đơn** và kiểm tra lại trước khi duyệt. Liên kết giao dịch chưa đồng nghĩa đã duyệt thanh toán."
        ],
        note: "Đơn cần có yêu cầu thanh toán đang hoạt động và thuộc phạm vi bạn được xử lý. Giao dịch đã liên kết với đơn khác sẽ bị từ chối."
      }],
    links: [{ label: "Mở đối soát thanh toán", href: "/payments/review", audience: "review" }],
  },
  {
    slug: "doi-soat",
    category: "payments",
    audience: "reconcile",
    title: "Đánh dấu đối soát hoặc tranh chấp",
    summary: "Cập nhật kết quả kiểm tra giao dịch đã phân bổ.",
    sections: [{
      id: "reconcile",
      noteKind: "limitation",
      title: "Giao dịch đã phân bổ",
      steps: [
        "Mở **Thanh toán chuyển khoản** trên chi tiết đơn, tìm **Giao dịch liên quan**.",
        "Trên giao dịch đã phân bổ, chọn **Đã đối soát** nếu đã kiểm tra khớp và đợi thông báo kết quả.",
        "Nếu có vấn đề và màn hình có ô ghi chú, nhập lý do trước rồi mới chọn **Có tranh chấp**. Nếu không có ô ghi chú, báo người quản trị kiểm tra."
      ],
      note: "**Có tranh chấp** bắt buộc có lý do. Hiện ô ghi chú chỉ hiển thị trong phần **Quyết định kế toán** khi bạn có quyền duyệt và đơn đang **Chờ duyệt thanh toán**; nếu không có ô này, chưa thể hoàn tất thao tác tranh chấp từ màn hình đó. **Đã đối soát** không yêu cầu ghi chú và không phải thao tác hoàn tiền."
    }],
  },
  {
    slug: "link-tra-cuu",
    category: "payments",
    audience: "tracking",
    title: "Tạo và thu hồi link tra cứu",
    summary: "Chia sẻ trang tra cứu công khai cho khách và kiểm soát thời hạn sử dụng.",
    sections: [
      {
        id: "create",
        title: "Tạo link",
        steps: [
          "Mở **Tạo link tra cứu đơn hàng**, nhập mã BH của đơn thuộc phạm vi được phép.",
          "Chọn **Tạo link tra cứu** và sao chép link kết quả để gửi đúng người nhận.",
          "Kiểm tra thời hạn được hiển thị. Link hết hạn **7 ngày sau thời điểm giao**; đơn đã giao quá thời hạn này không tạo được link mới."
        ],
        note: "Người có link có thể xem nội dung công khai của đơn và phần thanh toán/chứng từ được cung cấp trên trang. Chỉ chia sẻ cho người cần tra cứu."
      },
      {
        id: "revoke",
        noteKind: "warning",
        title: "Thu hồi link",
        steps: [
          "Nhập đúng mã đơn trên trang tạo link, chọn **Thu hồi link cũ**.",
          "Đọc hộp xác nhận rồi chọn **Thu hồi link**.",
          "Sau khi thành công, các link tra cứu chưa thu hồi của đơn đó đều bị vô hiệu hóa."
        ],
        note: "Thu hồi áp dụng cho **tất cả link** của đơn, không chỉ link vừa tạo. Nếu cần chia sẻ lại và đơn còn trong thời hạn cho phép, tạo link mới."
      }
    ],
    links: [{ label: "Tạo link tra cứu", href: "/generateLinkTracking", audience: "tracking" }],
  },
  {
    slug: "thong-bao",
    category: "notifications",
    audience: "notifications",
    title: "Xem và chọn thông báo cần nhận",
    summary: "Phân biệt hộp thông báo trong app và thông báo đẩy trên thiết bị.",
    sections: [
      {
        id: "inbox",
        title: "Đọc thông báo",
        steps: [
          "Mở biểu tượng chuông hoặc trang Thông báo để xem các mục của tài khoản.",
          "Mở thông báo cần kiểm tra; app chỉ cho mở nội dung đích khi bạn còn quyền truy cập.",
          "Dùng thao tác đánh dấu đã đọc khi đã xem xong."
        ],
        note: "Thông báo cũ có thể còn sau khi đơn bị xóa hoặc quyền của bạn thay đổi. Nếu không mở được đơn, kiểm tra lại từ danh sách hoặc nhờ người quản trị."
      },
      {
        id: "preferences",
        title: "Chọn loại thông báo",
        steps: [
          "Mở **Cài đặt thông báo**.",
          "Bật hoặc tắt các loại sự kiện hiện có trong danh sách của bạn.",
          "Bấm **Lưu** và đợi thông báo Đã lưu lựa chọn thông báo của bạn."
        ],
        note: "Danh sách phụ thuộc quy tắc hệ thống và quyền hiện tại. Nếu chưa có loại thông báo nào, nhờ quản trị kiểm tra; bật thông báo thiết bị không tự cấp thêm loại sự kiện."
      }
    ],
    links: [
      { label: "Xem thông báo", href: "/notifications", audience: "notifications" },
      { label: "Cài đặt thông báo", href: "/settings/notifications", audience: "notifications" }
    ],
  },
  {
    slug: "bat-thong-bao", category: "notifications", audience: "notifications", title: "Bật thông báo trên thiết bị",
    summary: "Thiết lập từng thiết bị và xử lý trường hợp đã chặn quyền thông báo.",
    sections: [
      {
        id: "push",
        title: "Bật thông báo đẩy",
        steps: [
          "Mở **Cài đặt thông báo** trên thiết bị muốn nhận.",
          "Chọn **Bật thông báo** và cho phép khi trình duyệt hỏi.",
          "Kiểm tra thiết bị hiển thị đang nhận thông báo đẩy. Mỗi thiết bị cần bật riêng.",
          "Để ngừng nhận trên thiết bị hiện tại, chọn **Tắt trên thiết bị này**."
        ],
        note: "Nếu đã chặn, bật lại quyền trong cài đặt trình duyệt hoặc hệ điều hành rồi quay lại app. Nếu trình duyệt báo không hỗ trợ, dùng thiết bị/trình duyệt hỗ trợ hoặc xem hộp thông báo trong app."
      },
      {
        id: "ios",
        title: "Cài app trước khi bật thông báo",
        paragraphs: ["Trên iPhone/iPad, bạn cần cài app từ Safari và mở từ biểu tượng Màn hình chính mới có thể bật thông báo. Android và máy tính cũng có hướng dẫn cài app từ trình duyệt ở liên kết bên dưới."]
      },
      {
        id: "missing",
        title: "Đã bật nhưng chưa nhận",
        steps: [
          "Kiểm tra kết nối mạng và quyền thông báo của thiết bị.",
          "Kiểm tra loại sự kiện mong muốn đã bật và đã **Lưu** trong **Cài đặt thông báo**.",
          "Mở hộp thông báo trong app để kiểm tra; nếu có trong hộp nhưng chưa xuất hiện ngoài thiết bị, ghi lại thiết bị và thời điểm để báo hỗ trợ."
        ]
      }
    ],
    links: [
      { label: "Cài đặt thông báo", href: "/settings/notifications", audience: "notifications" },
      { label: "Hướng dẫn cài đặt App", href: "/settings/notifications/install-guide", audience: "notifications" }
    ],
  },
  {
    slug: "nguoi-dung",
    category: "admin",
    audience: "users",
    title: "Quản lý người dùng",
    summary: "Tra cứu tài khoản và thực hiện các thao tác được cấp quyền.",
    sections: [
      {
        id: "list",
        title: "Xem tài khoản",
        paragraphs: ["Mở Người dùng để kiểm tra thông tin, vai trò và trạng thái hoạt động. Tài khoản tự đăng ký cần được quản trị gán vai trò và kích hoạt trước khi sử dụng."]
      },
      {
        id: "create",
        title: "Tạo tài khoản",
        audience: "createUser",
        steps: [
          "Chọn **Tạo người dùng**, nhập tên, số điện thoại, mật khẩu và vai trò theo form.",
          "Chọn **Tạo tài khoản** và kiểm tra tài khoản trong danh sách. Tài khoản mới do quản trị tạo cũng ở trạng thái chưa hoạt động; cần được kích hoạt và có vai trò để sử dụng."
        ]
      },
      {
        id: "edit",
        title: "Sửa thông tin",
        audience: "editUser",
        steps: [
          "Mở form chỉnh sửa người dùng, sửa thông tin cần thiết.",
          "Chọn **Lưu thông tin** và kiểm tra kết quả."
        ]
      },
      {
        id: "role",
        noteKind: "warning",
        title: "Gán vai trò",
        audience: "assignRole",
        steps: [
          "Chọn vai trò trong form người dùng và bấm **Lưu vai trò**.",
          "Nhờ người dùng tải lại app để kiểm tra chức năng mới."
        ],
        note: "Không tự đổi vai trò của mình; chỉ admin được gán vai trò admin. App bảo vệ tài khoản admin hoạt động cuối cùng."
      },
      {
        id: "active",
        title: "Kích hoạt hoặc vô hiệu hóa",
        audience: "activateUser",
        paragraphs: ["Trong form **Chỉnh sửa người dùng**, chọn **Mở tài khoản** để kích hoạt hoặc **Khoá tài khoản** để vô hiệu hóa. Đảm bảo tài khoản có vai trò trước khi hướng dẫn đăng nhập. Không tự vô hiệu hóa mình hoặc vô hiệu hóa admin hoạt động cuối cùng. Thay đổi trạng thái hoạt động thu hồi phiên đăng nhập cũ."]
      },
      {
        id: "password",
        noteKind: "warning",
        title: "Đặt lại mật khẩu",
        audience: "resetPassword",
        steps: [
          "Nhập **Mật khẩu mới** trong form chỉnh sửa tài khoản.",
          "Chọn **Đặt lại mật khẩu**. Người dùng cần đăng nhập lại với mật khẩu mới."
        ],
        note: "Gửi mật khẩu qua kênh riêng phù hợp, không đưa vào ảnh báo lỗi hoặc ghi chú đơn."
      },
      {
        id: "delete",
        title: "Xóa người dùng",
        audience: "deleteUser",
        paragraphs: ["Chọn Xóa và đọc hộp xác nhận Xóa người dùng trước khi xác nhận. App không cho tự xóa mình hoặc xóa admin hoạt động cuối cùng. Nếu bị từ chối do dữ liệu liên quan, đọc lỗi và kiểm tra trước khi tiếp tục."]
      }
    ],
    links: [{ label: "Mở Người dùng", href: "/users", audience: "users" }],
  },
  {
    slug: "nhom-quyen",
    category: "admin",
    audience: "roles",
    title: "Quản lý vai trò và nhóm quyền",
    summary: "Xem vai trò và hiểu ảnh hưởng của quyền tới chức năng, dữ liệu và hướng dẫn.",
    sections: [
      {
        id: "read",
        title: "Xem vai trò",
        paragraphs: ["Mở Vai trò để xem các nhóm hiện có. Quyền được gán vào vai trò sẽ ảnh hưởng những người đang thuộc vai trò đó, gồm cả nội dung hướng dẫn sử dụng."]
      },
      {
        id: "create",
        title: "Tạo vai trò",
        audience: "createRole",
        steps: ["Mở form tạo vai trò, nhập thông tin và chọn các quyền cần thiết theo công việc.", "Lưu, kiểm tra lại nhóm vừa tạo trước khi gán cho người dùng."]
      },
      {
        id: "edit",
        noteKind: "warning",
        title: "Sửa quyền",
        audience: "editRole",
        steps: ["Mở form sửa vai trò và rà soát từng quyền cần bổ sung hoặc thu hồi.", "**Lưu thay đổi**, rồi kiểm tra lại với tài khoản thuộc vai trò đó."],
        note: "Vai trò admin được bảo vệ. Khi sửa vai trò của chính mình, bạn không thể tự gỡ quyền quản lý vai trò. Quyền xem trang, xem chi tiết và thực hiện thao tác là những điều kiện riêng; cấp một quyền sửa không mặc nhiên mở mọi màn hình."
      },
      {
        id: "delete",
        title: "Gỡ người dùng và xóa vai trò",
        audience: "deleteRole",
        paragraphs: ["Không thể xóa vai trò còn người dùng hoặc vai trò của chính mình. Thao tác gỡ toàn bộ người dùng bị chặn nếu nhóm còn người đang hoạt động; chuyển người dùng sang nhóm phù hợp trước. Đọc hộp xác nhận trước thao tác xóa."]
      }],
    links: [{ label: "Mở Vai trò", href: "/roles", audience: "roles" }],
  },
  {
    slug: "quy-tac-thong-bao",
    category: "admin",
    audience: "notificationRules",
    title: "Cấu hình quy tắc thông báo",
    summary: "Chọn sự kiện và nhóm quyền nhận thông báo ở cấp hệ thống.",
    sections: [{
      id: "rules",
      title: "Điều chỉnh quy tắc",
      steps: [
        "Mở Quản lý thông báo, tìm sự kiện cần điều chỉnh.",
        "Kiểm tra trạng thái bật/tắt và các quyền nhận thông báo được chọn.",
        "Bấm **Lưu cấu hình**, kiểm tra lại với tài khoản nhận phù hợp."
      ],
      note: "Quy tắc hệ thống còn kết hợp phạm vi người nhận và lựa chọn cá nhân. Một sự kiện bật không có nghĩa mọi tài khoản hoặc mọi thiết bị đều nhận."
    }],
    links: [{ label: "Quản lý thông báo", href: "/settings/notifications/manage", audience: "notificationRules" }],
  },
  {
    slug: "lich-lam-viec",
    category: "admin",
    audience: "calendar",
    title: "Lịch hoạt động và ngày nghỉ",
    summary: "Cấu hình thời gian làm việc phục vụ theo dõi thời hạn đơn.",
    sections: [{
      id: "schedule",
      title: "Lưu lịch",
      steps: [
        "Mở **Lịch hoạt động & Ngày nghỉ**, kiểm tra lịch làm việc đang áp dụng.",
        "Điều chỉnh thời gian làm việc trong form rồi bấm **Lưu cấu hình**.",
        "Ở **Thêm Ngày Nghỉ / Lễ / Tết**, nhập thông tin ngày nghỉ và chọn **Thêm ngày nghỉ**.",
        "Kiểm tra danh sách; nếu cần xóa ngày nghỉ, đọc hộp xác nhận trước khi xóa."
      ],
      note: "Đối chiếu lịch với lịch vận hành thực tế trước khi thay đổi vì app sử dụng lịch để tính thời gian làm việc."
    }],
    links: [{ label: "Mở lịch hoạt động", href: "/settings/calendar", audience: "calendar" }],
  },
  {
    slug: "phuong-tien",
    category: "admin",
    audience: "vehicles",
    title: "Danh mục phương tiện vận chuyển",
    summary: "Duy trì các lựa chọn xe dùng khi điều phối đơn hàng.",
    sections: [{
      id: "vehicles",
      title: "Cập nhật danh mục",
      steps: [
        "Mở Phương tiện vận chuyển.",
        "Chọn **Thêm xe**, nhập thông tin rồi bấm **Thêm vào danh mục**. Để sửa xe đã có, chọn **Chỉnh sửa** và bấm **Lưu thay đổi**.",
        "Trong form chỉnh sửa, chọn **Ngừng sử dụng** nếu xe không còn dùng hoặc **Cho hoạt động** khi sử dụng lại. Kiểm tra danh sách lựa chọn khi điều phối."
      ]
    }],
    links: [{ label: "Mở phương tiện", href: "/settings/vehicles", audience: "vehicles" }],
  },
  {
    slug: "cau-hinh-thanh-toan",
    category: "admin",
    audience: "paymentSettings",
    title: "Cấu hình thanh toán và tài khoản nhận",
    summary: "Kiểm tra chính sách thanh toán và tài khoản ngân hàng mặc định.",
    sections: [{
      id: "read",
      title: "Kiểm tra cấu hình",
      paragraphs: ["Mở **Cấu hình thanh toán** để xem chính sách và danh sách tài khoản nhận tiền. Kiểm tra tài khoản mặc định khi đơn không tạo được yêu cầu thanh toán."]
    },
    {
      id: "edit",
      noteKind: "warning",
      title: "Thay đổi cấu hình",
      audience: "editPaymentSettings",
      steps: [
        "Điều chỉnh chính sách trong form và chọn **Lưu chính sách**.",
        "Để thêm tài khoản nhận tiền, nhập đúng thông tin ngân hàng, số tài khoản và tên chủ tài khoản, rồi chọn **Thêm tài khoản**.",
        "Dùng **Đặt mặc định** trên tài khoản cần dùng và kiểm tra thông báo kết quả."
      ],
      note: "Đổi tài khoản mặc định không thay đổi yêu cầu thanh toán cũ. Kiểm tra tài khoản nhận hiển thị trên từng đơn trước khi hướng dẫn khách chuyển tiền."
    }],
    links: [{ label: "Mở cấu hình thanh toán", href: "/settings/payments", audience: "paymentSettings" }],
  },
  {
    slug: "dung-luong",
    category: "admin",
    audience: "storage",
    title: "Theo dõi dung lượng dữ liệu",
    summary: "Đọc tình trạng lưu trữ và thông tin các lần dọn dữ liệu.",
    sections: [{
      id: "storage",
      title: "Kiểm tra dung lượng",
      steps: [
        "Mở Dung lượng dữ liệu và đọc các số liệu đang hiển thị.",
        "Mở chi tiết lần dọn dữ liệu nếu có để xem kết quả hoặc lỗi.",
        "Nếu có cảnh báo/lỗi, gửi thời điểm và thông tin lần chạy cho người phụ trách hệ thống."
      ],
      note: "Trang hướng dẫn không yêu cầu tự xóa dữ liệu đơn hoặc ảnh để giải phóng dung lượng."
    }],
    links: [{ label: "Mở dung lượng dữ liệu", href: "/settings/storage", audience: "storage" }],
  },
  {
    slug: "lich-su",
    category: "admin",
    audience: "audit",
    title: "Tra cứu lịch sử thao tác",
    summary: "Kiểm tra ai đã thay đổi đơn và nội dung thay đổi.",
    sections: [{
      id: "audit",
      title: "Tra cứu",
      steps: [
        "Mở Lịch sử từ menu.",
        "Nhập mã đơn hoặc tên khách hàng vào ô tìm kiếm để lọc lịch sử liên quan, rồi đối chiếu thời gian trong kết quả.",
        "Đối chiếu người thực hiện, thời gian, thay đổi và ghi chú đang hiển thị."
      ],
      note: "Lịch sử cũng giới hạn theo phạm vi đơn được phép. Không thấy kết quả có thể do bộ lọc, quyền hoặc đơn đã bị xóa."
    }],
    links: [{ label: "Mở Lịch sử", href: "/audit", audience: "audit" }],
  },
  {
    slug: "xu-ly-loi",
    category: "support",
    audience: "common",
    title: "Khi không thao tác được hoặc lưu bị lỗi",
    summary: "Kiểm tra quyền, dữ liệu mới, kết nối và kết quả trước khi thử lại.",
    sections: [
      {
        id: "missing",
        title: "Không thấy chức năng hoặc không mở được nội dung",
        steps: [
          "Kiểm tra bạn đang đăng nhập đúng tài khoản.",
          "Tải lại trang để nhận quyền và dữ liệu mới nhất; kiểm tra các bộ lọc đang chọn.",
          "Nếu vẫn thiếu chức năng cần dùng, gửi tên màn hình và việc cần làm cho người quản trị kiểm tra quyền."
        ],
        note: "Không thấy nút có thể do quyền, phạm vi dữ liệu hoặc trạng thái hiện tại; không nhất thiết là lỗi app."
      },
      {
        id: "conflict",
        title: "Có cập nhật mới khi đang chỉnh sửa",
        steps: [
          "Đọc hộp **Có cập nhật mới** và đối chiếu dữ liệu với nội dung đang nhập.",
          "**Chấp nhận thay đổi** sẽ nhận dữ liệu mới và bỏ phần sửa tương ứng. **Tiếp tục chỉnh sửa** giữ phần bạn đang sửa để kiểm tra tiếp.",
          "Kiểm tra lại trước khi lưu. Nếu app yêu cầu tải lại do xung đột, lưu riêng ghi chú cần giữ rồi tải lại."
        ],
        note: "**Tiếp tục chỉnh sửa** không đảm bảo lưu được; app vẫn kiểm tra quyền và dữ liệu hiện tại khi nhận thao tác."
      },
      {
        id: "network",
        title: "Mất mạng hoặc không rõ đã lưu chưa",
        steps: [
          "Kiểm tra kết nối và chờ thao tác đang chạy kết thúc.",
          "Mở lại dữ liệu để kiểm tra kết quả trước khi bấm lại, đặc biệt với tạo đơn và thanh toán.",
          "Nếu lỗi lặp lại, ghi lại thông báo lỗi nguyên văn và thời điểm để báo hỗ trợ."
        ]
      },
      {
        id: "upload",
        title: "Ảnh tải lên thất bại",
        paragraphs: [
          "Kiểm tra kết nối, định dạng và dung lượng theo thông báo của bộ chọn ảnh. Kiểm tra ảnh đã xuất hiện chưa trước khi tải lại. Nếu lỗi quyền hoặc giai đoạn, xem lại trạng thái hiện tại và loại ảnh đang chọn."
        ]
      }
    ],
  },
  {
    slug: "bao-loi",
    category: "support",
    audience: "common",
    title: "Gửi thông tin để được hỗ trợ",
    summary: "Mẫu báo lỗi ngắn giúp người phụ trách tìm đúng vấn đề.",
    sections: [{
      id: "report",
      title: "Thông tin cần gửi",
      steps: [
        "Tên màn hình và việc bạn đang muốn thực hiện.",
        "Mã đơn liên quan (nếu có), thời điểm xảy ra và các bước vừa thao tác.",
        "Nội dung lỗi nguyên văn; ảnh chụp màn hình đã che thông tin không cần thiết.",
        "Thiết bị, trình duyệt đang dùng và lỗi xảy ra một lần hay lặp lại."
      ],
      note: "Gửi qua kênh hỗ trợ nội bộ đang dùng hoặc cho người quản trị app. Không gửi mật khẩu, mã bí mật, link tra cứu riêng tư hoặc thông tin khách hàng không cần thiết."
    },
    {
      id: "template",
      title: "Mẫu có thể sao chép",
      paragraphs: [
        "Màn hình: …\nTôi muốn: …\nMã đơn: …\nThời điểm: …\nCác bước đã làm: …\nThông báo lỗi: …\nThiết bị / trình duyệt: …\nKết quả sau khi kiểm tra lại: …"
      ]
    }],
  },
];
