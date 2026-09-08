export const HELP_CATEGORIES = [
  { id: "start", title: "Bắt đầu", description: "Làm quen với app và phạm vi công việc của bạn." },
  { id: "orders", title: "Đơn hàng & giao nhận", description: "Từ tạo đơn, soạn hàng đến bàn giao và minh chứng." },
  { id: "payments", title: "Thanh toán & tra cứu", description: "Theo dõi thanh toán, kiểm tra giao dịch và chia sẻ đơn." },
  { id: "notifications", title: "Thông báo", description: "Chọn thông báo cần nhận và thiết lập thiết bị." },
  { id: "admin", title: "Quản trị", description: "Tài khoản, nhóm quyền và cấu hình vận hành." },
  { id: "support", title: "Gặp vấn đề & hỗ trợ", description: "Kiểm tra nhanh và biết cần cung cấp gì khi báo lỗi." },
] as const;
export type HelpCategory = typeof HELP_CATEGORIES[number]["id"];
export interface HelpSection {
  id: string;
  title: string;
  paragraphs?: readonly string[];
  steps?: readonly string[];
  /** Body strings support **emphasis**; headings remain plain text. */
  note?: string;
  noteKind?: "info" | "warning" | "limitation";
}
export interface HelpArticle {
  slug: string;
  category: HelpCategory;
  title: string;
  summary: string;
  sections: readonly HelpSection[];
  links: readonly { label: string; href: string }[];
}
