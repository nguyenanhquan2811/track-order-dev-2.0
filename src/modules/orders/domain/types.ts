import type { OrderStatus, PaymentStatus, OrderDelivery, OrderType } from '@prisma/client';

/** Version-tracked order aggregate root */
export interface OrderAggregate {
  id: number;
  orderCode: string;
  version: number;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  orderDelivery: OrderDelivery;
  orderType: OrderType;
  createdById: number;
  deliveryPersonId: number | null;
  deliveredAt: Date | null;
}

/** Error that is safe to show directly in the order-management UI. */
export class OrderOperationError extends Error {
  constructor(message: string, public readonly code = "ORDER_OPERATION_FAILED") {
    super(message);
    this.name = "OrderOperationError";
  }
}

/** Single factory for every business error emitted by the orders module. */
export const orderErrors = {
  // common errors
  notFound: () => new OrderOperationError("⚠ Không tìm thấy đơn hàng hoặc đơn hàng đã bị xoá."),

  // forbidden errors
  forbidden: (message?: string) => new OrderOperationError(
    message ?? "⚠ Bạn không có quyền thực hiện thao tác này trên đơn hàng.",
  ),

  // update delivery errors
  // version conflict
  versionConflict: () => new OrderOperationError(
    "Đơn vừa được cập nhật. Vui lòng tải lại trang.",
    "VERSION_CONFLICT",
  ),


  invalidStatusTransition: (reason?: string) => new OrderOperationError(reason ? `⚠ ${reason}.` : "⚠ Trạng thái được chọn không hợp lệ với đơn hàng hiện tại."),
  invalidPaymentTransition: () => new OrderOperationError("⚠ Trạng thái thanh toán được chọn không hợp lệ với đơn hàng hiện tại."),
  paymentApprovalRequired: () => new OrderOperationError("Chỉ có thể xác nhận đã thanh toán khi đơn đang chờ duyệt thanh toán."),
  paymentWorkflowRequired: () => new OrderOperationError("Vui lòng sử dụng quy trình kiểm tra thanh toán mới cho đơn hàng này."),
  paymentProofRequired: () => new OrderOperationError("Cần có ảnh chứng từ thanh toán trước khi xác nhận đã thanh toán."),
  driverUnavailable: () => new OrderOperationError("⚠ Nhân viên giao hàng được chọn không tồn tại hoặc đã ngừng hoạt động."),
  driverChangeLocked: () => new OrderOperationError("Không thể đổi người giao khi đơn đang giao."),
  invalidUpload: () => new OrderOperationError("Tệp tải lên không hợp lệ. Vui lòng chọn lại ảnh và thử lại."),
  uploadNotFound: () => new OrderOperationError("Không tìm thấy ảnh vừa tải lên. Vui lòng tải lại ảnh."),
  uploadServiceUnavailable: () => new OrderOperationError("Không thể xử lý ảnh trên máy chủ. Vui lòng thử lại sau."),
  photoNotFound: () => new OrderOperationError("Không tìm thấy ảnh minh chứng hoặc ảnh đã bị xoá."),
  photoLocked: () => new OrderOperationError("Không thể xoá ảnh giao hàng sau khi đơn đã hoàn tất."),
  paymentEvidenceRequired: () => new OrderOperationError("Cần giữ lại ít nhất một ảnh chứng từ thanh toán."),
  paymentEvidenceLocked: () => new OrderOperationError("Thanh toán đã được duyệt nên không thể thay đổi chứng từ."),
  beforeDeliveryPhotoNotAllowed: () => new OrderOperationError("Chỉ có thể tải ảnh trước khi giao khi đơn đang ở trạng thái đã chuẩn bị."),
  completionPhotoNotAllowed: () => new OrderOperationError("Chưa thể tải ảnh hoàn tất giao hàng ở trạng thái đơn hàng hiện tại."),
  uploadFailed: (fileName?: string) => new OrderOperationError(fileName ? `Không thể tải ảnh “${fileName}”. Vui lòng thử lại.` : "Không thể tải ảnh lên máy chủ. Vui lòng thử lại."),
  invalidCursor: () => new OrderOperationError("Không thể tải trang đơn hàng này. Vui lòng quay lại danh sách và thử lại."),
  invalidOrderCode: () => new OrderOperationError("Mã đơn hàng chỉ được gồm tiền tố BH và các chữ số."),
  duplicateOrderCode: (orderCode: string) => new OrderOperationError(`Mã đơn hàng “${orderCode}” đã tồn tại.`),
  paidOrderCreation: () => new OrderOperationError("Đơn mới cần được gửi duyệt trước khi xác nhận đã thanh toán."),
  paymentAmountRequired: () => new OrderOperationError("Vui lòng nhập số tiền cần thanh toán hợp lệ trước khi dùng thanh toán chuyển khoản."),
  paymentAmountLocked: () => new OrderOperationError("Không thể sửa số tiền khi thanh toán đang chờ duyệt hoặc đã được xác nhận."),
  defaultBankAccountRequired: () => new OrderOperationError("Chưa cấu hình tài khoản ngân hàng mặc định đang hoạt động. Vui lòng liên hệ quản trị viên."),
  financialActivityPreventsDelete: () => new OrderOperationError("Đơn đã có hoạt động tài chính nên không thể xóa. Hãy chuyển đơn sang trạng thái đã hủy."),
  providerCancellationPreventsDelete: () => new OrderOperationError("Yêu cầu thanh toán payOS chưa được hủy hoàn toàn. Hãy hủy đơn và chờ hệ thống đóng mã QR trước khi xóa."),
  createFailed: () => new OrderOperationError("Không thể tạo đơn hàng lúc này. Vui lòng thử lại sau."),
};
