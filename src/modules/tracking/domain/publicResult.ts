export interface PublicOperationFailure {
  status: number;
  message: string;
}

export type PublicOperationResult<T> =
  | { success: true; message: string; data: T }
  | { success: false; error: PublicOperationFailure };

export const publicResult = {
  success: <T>(data: T, message: string): PublicOperationResult<T> => ({
    success: true,
    message,
    data,
  }),
  failure: <T = never>(status: number, message: string): PublicOperationResult<T> => ({
    success: false,
    error: { status, message },
  }),
};
