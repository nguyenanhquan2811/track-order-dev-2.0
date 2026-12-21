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

/** Lỗi nghiệp vụ thuần dữ liệu, an toàn khi đi qua Server Action/Vercel. */
export interface OrderOperationFailure {
  code: string;
  message: string;
}

export type OrderOperationResult<T> =
  | { success: true; message: string; data: T }
  | { success: false; error: OrderOperationFailure };

function failure(message: string, code = "ORDER_OPERATION_FAILED"): OrderOperationFailure {
  return { code, message };
}

export function isOrderOperationFailure(value: unknown): value is OrderOperationFailure {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<OrderOperationFailure>;
  return typeof candidate.code === "string" && typeof candidate.message === "string";
}

export const orderResult = {
  success: <T>(data: T, message = "Thao tác thành công."): OrderOperationResult<T> => ({
    success: true,
    message,
    data,
  }),
  failure: <T = never>(error: OrderOperationFailure): OrderOperationResult<T> => ({ success: false, error }),
};

/** Single factory for every business error emitted by the orders module. */
export const orderErrors = {
  // common errors
  notFound: () => failure("⚠ Không tìm thấy đơn hàng hoặc đơn hàng đã bị xoá.", "ORDER_NOT_FOUND"),
  unauthenticated: () => failure("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", "UNAUTHENTICATED"),

  // forbidden errors
  forbidden: (message?: string) => failure(
    message ?? "⚠ Bạn không có quyền thực hiện thao tác này trên đơn hàng.",
    "FORBIDDEN",
  ),

  // update delivery errors
  // version conflict
  versionConflict: () => failure(
    "Đơn vừa được cập nhật. Vui lòng tải lại trang.",
    "VERSION_CONFLICT",
  ),

  invalidStatusTransition: (reason?: string) => failure(reason ? `${reason}.` : "Trạng thái được chọn không hợp lệ với đơn hàng hiện tại.", "INVALID_STATUS_TRANSITION"),
  invalidPaymentTransition: () => failure("Trạng thái thanh toán được chọn không hợp lệ với đơn hàng hiện tại.", "INVALID_PAYMENT_TRANSITION"),
  paymentApprovalRequired: () => failure("Chỉ có thể xác nhận đã thanh toán khi đơn đang chờ duyệt thanh toán.", "PAYMENT_APPROVAL_REQUIRED"),
  paymentWorkflowRequired: () => failure("Vui lòng sử dụng quy trình kiểm tra thanh toán mới cho đơn hàng này.", "PAYMENT_WORKFLOW_REQUIRED"),
  paymentProofRequired: () => failure("Cần có ảnh chứng từ thanh toán trước khi xác nhận đã thanh toán.", "PAYMENT_PROOF_REQUIRED"),
  driverUnavailable: () => failure("Nhân viên giao hàng được chọn không tồn tại hoặc đã ngừng hoạt động.", "DRIVER_UNAVAILABLE"),
  driverChangeLocked: () => failure("Không thể đổi người giao khi đơn đang giao.", "DRIVER_CHANGE_LOCKED"),
  deliveryMethodLocked: () => failure("Không thể đổi hình thức nhận hàng khi đơn đang giao, đã giao hoặc đã hủy.", "DELIVERY_METHOD_LOCKED"),
  orderTypeLocked: () => failure("Không thể đổi loại đơn hàng sau khi đơn đã giao hoặc đã hủy.", "ORDER_TYPE_LOCKED"),
  invalidUpload: () => failure("Tệp tải lên không hợp lệ. Vui lòng chọn lại ảnh và thử lại.", "INVALID_UPLOAD"),
  uploadNotFound: () => failure("Không tìm thấy ảnh vừa tải lên. Vui lòng tải lại ảnh.", "UPLOAD_NOT_FOUND"),
  uploadServiceUnavailable: () => failure("Không thể xử lý ảnh trên máy chủ. Vui lòng thử lại sau.", "UPLOAD_SERVICE_UNAVAILABLE"),
  receiptVerificationUnavailable: () => failure("Chưa xác minh được ảnh đã tải. Hãy đợi ít giây rồi bấm Kiểm lại ảnh.", "RECEIPT_VERIFY_UNAVAILABLE"),
  photoNotFound: () => failure("Không tìm thấy ảnh minh chứng hoặc ảnh đã bị xoá.", "PHOTO_NOT_FOUND"),
  photoDeletionUnconfirmed: () => failure(
    "Chưa xác nhận xóa đầy đủ ảnh gốc và ảnh thu nhỏ. Thao tác chưa hoàn tất; vui lòng thử lại.",
    "PHOTO_DELETION_UNCONFIRMED",
  ),
  photoDeletionSyncFailed: () => failure(
    "Đã xác nhận xóa tệp ảnh, nhưng chưa xác nhận cập nhật xong danh sách ảnh của đơn. Vui lòng tải lại trang và thử lại nếu ảnh vẫn còn trong danh sách.",
    "PHOTO_DELETION_SYNC_FAILED",
  ),
  photoLocked: () => failure("Không thể xoá ảnh giao hàng sau khi đơn đã hoàn tất.", "PHOTO_LOCKED"),
  paymentEvidenceRequired: () => failure("Cần giữ lại ít nhất một ảnh chứng từ thanh toán.", "PAYMENT_EVIDENCE_REQUIRED"),
  paymentEvidenceLocked: () => failure("Thanh toán đã được duyệt nên không thể thay đổi chứng từ.", "PAYMENT_EVIDENCE_LOCKED"),
  beforeDeliveryPhotoNotAllowed: () => failure("Chỉ có thể tải ảnh trước khi giao khi đơn đang ở trạng thái đã chuẩn bị.", "BEFORE_DELIVERY_PHOTO_NOT_ALLOWED"),
  completionPhotoNotAllowed: () => failure("Chưa thể tải ảnh hoàn tất giao hàng ở trạng thái đơn hàng hiện tại.", "COMPLETION_PHOTO_NOT_ALLOWED"),
  uploadFailed: (fileName?: string) => failure(fileName ? `Không thể tải ảnh “${fileName}”. Vui lòng thử lại.` : "Không thể tải ảnh lên máy chủ. Vui lòng thử lại.", "UPLOAD_FAILED"),
  invalidCursor: () => failure("Không thể tải trang đơn hàng này. Vui lòng quay lại danh sách và thử lại.", "INVALID_CURSOR"),
  invalidOrderCode: () => failure("Mã đơn hàng chỉ được gồm tiền tố BH và 5 chữ số.", "INVALID_ORDER_CODE"),
  duplicateOrderCode: (orderCode: string) => failure(`Mã đơn hàng “${orderCode}” đã tồn tại.`, "DUPLICATE_ORDER_CODE"),
  paidOrderCreation: () => failure("Đơn mới cần được gửi duyệt trước khi xác nhận đã thanh toán.", "PAID_ORDER_CREATION"),
  paymentAmountLocked: () => failure("Không thể sửa số tiền khi thanh toán đang chờ duyệt hoặc đã được xác nhận.", "PAYMENT_AMOUNT_LOCKED"),
  defaultBankAccountRequired: () => failure("Chưa cấu hình tài khoản ngân hàng mặc định đang hoạt động. Vui lòng liên hệ quản trị viên.", "DEFAULT_BANK_ACCOUNT_REQUIRED"),
  financialActivityPreventsDelete: () => failure("Đơn đã có hoạt động tài chính nên không thể xóa. Hãy chuyển đơn sang trạng thái đã hủy.", "FINANCIAL_ACTIVITY_PREVENTS_DELETE"),
  providerCancellationPreventsDelete: () => failure("Yêu cầu thanh toán payOS chưa được hủy hoàn toàn. Hãy hủy đơn và chờ hệ thống đóng mã QR trước khi xóa.", "PROVIDER_CANCELLATION_PREVENTS_DELETE"),
  createFailed: () => failure("Không thể tạo đơn hàng lúc này. Vui lòng thử lại sau."),
  operationFailed: () => failure("Không thể hoàn tất thao tác với đơn hàng. Vui lòng thử lại sau."),
  invalidInput: (message = "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.") => failure(message, "INVALID_INPUT"),
};
