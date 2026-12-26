import {
  OrderComplaintIssueType,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderDelivery,
  OrderType,
} from "@prisma/client";
import { z } from "zod";

export const COMPLAINT_PHOTO_MAX_SIZE_BYTES = 10 * 1024 * 1024;
export const COMPLAINT_PHOTO_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
] as const;

export const createComplaintSchema = z.object({
  orderId: z.number().int().positive("ID đơn hàng không hợp lệ"),
  note: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập ghi chú khiếu nại (tối thiểu 3 ký tự)")
    .max(2000, "Ghi chú khiếu nại tối đa 2000 ký tự"),
});

export const updateComplaintSchema = z.object({
  complaintId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  note: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập ghi chú khiếu nại (tối thiểu 3 ký tự)")
    .max(2000, "Ghi chú khiếu nại tối đa 2000 ký tự"),
});

export const acceptComplaintSchema = z.object({
  complaintId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  note: z.string().trim().max(1000, "Ghi chú tối đa 1000 ký tự").optional().nullable(),
});

export const decideComplaintSchema = z.object({
  complaintId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  verdict: z.nativeEnum(OrderComplaintVerdict),
  issueType: z.nativeEnum(OrderComplaintIssueType).nullable().default(null),
  resolution: z.nativeEnum(OrderComplaintResolution),
  resolutionNote: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập ghi chú kết luận kiểm tra")
    .max(2000, "Ghi chú kết luận tối đa 2000 ký tự"),
  replacementOrderType: z.nativeEnum(OrderType).optional(),
  replacementOrderDelivery: z.nativeEnum(OrderDelivery).optional(),
});

export const returnComplaintToReviewSchema = z.object({
  complaintId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  note: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do chuyển lại kiểm tra (tối thiểu 3 ký tự)")
    .max(2000, "Lý do tối đa 2000 ký tự"),
});

export const resolveComplaintSchema = z.object({
  complaintId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  note: z.string().trim().max(1000, "Ghi chú tối đa 1000 ký tự").optional().nullable(),
});

export const cancelComplaintSchema = z.object({
  complaintId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  reason: z
    .string()
    .trim()
    .min(3, "Vui lòng nhập lý do huỷ khiếu nại (tối thiểu 3 ký tự)")
    .max(1000, "Lý do huỷ tối đa 1000 ký tự"),
});

export const complaintPhotoMetaSchema = z.object({
  complaintId: z.number().int().positive(),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(COMPLAINT_PHOTO_ALLOWED_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(COMPLAINT_PHOTO_MAX_SIZE_BYTES),
  thumbnail: z.object({
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    sizeBytes: z.number().int().positive().max(2 * 1024 * 1024),
  }).optional(),
});

export const finalizeComplaintPhotosSchema = z.object({
  complaintId: z.number().int().positive(),
  uploads: z.array(complaintPhotoMetaSchema.omit({ complaintId: true, fileName: true }).extend({
    path: z.string().min(1).max(500),
  })).min(1).max(10),
});

export const deleteComplaintPhotoSchema = z.object({
  complaintId: z.number().int().positive(),
  photoId: z.number().int().positive(),
});

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

export const complaintListFilterSchema = z.object({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  status: z.preprocess(emptyToUndefined, z.nativeEnum(OrderComplaintStatus).optional()),
  verdict: z.preprocess(emptyToUndefined, z.nativeEnum(OrderComplaintVerdict).optional()),
  resolution: z.preprocess(emptyToUndefined, z.nativeEnum(OrderComplaintResolution).optional()),
  mine: z.preprocess(emptyToUndefined, z.enum(["1", "true"]).optional()),
  cursor: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().optional()),
  take: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(50).default(25)),
});

export type ComplaintOperationFailure = {
  success: false;
  error: { code: string; message: string };
};

export type ComplaintOperationResult<T> =
  | { success: true; data: T; message?: string }
  | ComplaintOperationFailure;

export const complaintErrors = {
  unauthenticated: (): ComplaintOperationFailure => ({
    success: false,
    error: { code: "UNAUTHENTICATED", message: "Vui lòng đăng nhập để tiếp tục." },
  }),
  forbidden: (message = "Bạn không có quyền thực hiện thao tác khiếu nại này."): ComplaintOperationFailure => ({
    success: false,
    error: { code: "FORBIDDEN", message },
  }),
  notFound: (message = "Không tìm thấy phiếu khiếu nại."): ComplaintOperationFailure => ({
    success: false,
    error: { code: "NOT_FOUND", message },
  }),
  invalidInput: (message = "Dữ liệu khiếu nại chưa hợp lệ."): ComplaintOperationFailure => ({
    success: false,
    error: { code: "INVALID_INPUT", message },
  }),
  versionConflict: (): ComplaintOperationFailure => ({
    success: false,
    error: { code: "VERSION_CONFLICT", message: "Phiếu khiếu nại vừa được cập nhật bởi người khác. Vui lòng tải lại trang." },
  }),
  invalidTransition: (message = "Trạng thái phiếu khiếu nại không cho phép thao tác này."): ComplaintOperationFailure => ({
    success: false,
    error: { code: "INVALID_TRANSITION", message },
  }),
  operationFailed: (message = "Không thể xử lý yêu cầu khiếu nại. Vui lòng thử lại."): ComplaintOperationFailure => ({
    success: false,
    error: { code: "COMPLAINT_OPERATION_FAILED", message },
  }),
};
