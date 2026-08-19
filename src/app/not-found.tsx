import NotFound from "@/shared/components/404Page";

export default function GlobalNotFound() {
    return (
        <NotFound
            title="404 - Không tìm thấy trang"
            description="Trang bạn đang tìm kiếm không tồn tại, đã bị xóa hoặc đường dẫn đã thay đổi."
            href="/orders"
            backText="Quay lại danh sách đơn"
            homeHref="/"
            homeText="Trang chủ"
            iconType="page"
            hintText="Gợi ý: Kiểm tra lại đường dẫn URL trên trình duyệt hoặc quay về trang chủ."
        />
    );
}
