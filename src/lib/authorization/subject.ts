/**
 * Contract đầu vào tối thiểu của authorization kernel.
 *
 * Kernel đặt type này trong `src/lib` để không phụ thuộc ngược vào
 * `src/modules/authz`. `Actor` đầy đủ của ứng dụng tương thích theo structural
 * typing và có thể truyền trực tiếp vào evaluator. Subject không chứa dữ liệu
 * target/order; dữ liệu đó đi riêng qua `BusinessActionContextMap`.
 */
export interface AuthorizationSubject {
  /** ID ổn định của user; giá trị `0` được dành cho anonymous actor. */
  id: number;
  /** Account phải active trước khi mọi permission hoặc invariant được xét. */
  isActive: boolean;
  /** Chỉ dùng cho một số invariant đặc biệt, không phải nguồn grant chính. */
  roleSlug: string | null;
  /**
   * Permission code runtime lấy từ DB/session.
   * Giữ kiểu `string[]` readonly vì dữ liệu ngoài có thể chứa code cũ/lạ; kernel
   * chỉ công nhận code xuất hiện trong canonical permission registry.
   */
  permissions: readonly string[];
}
