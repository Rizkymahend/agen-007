export interface ApiSuccess<T> {
  success: true;
  data: T;
  error: null;
  meta?: { total: number; limit: number; offset: number };
}

export interface ApiFailure {
  success: false;
  data: null;
  error: { code: string; message: string };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export const ok = <T>(data: T, meta?: ApiSuccess<T>['meta']): ApiSuccess<T> =>
  meta ? { success: true, data, error: null, meta } : { success: true, data, error: null };

export const fail = (code: string, message: string): ApiFailure => ({
  success: false,
  data: null,
  error: { code, message },
});

/** Error carrying an HTTP status and a message that is safe to show to the client. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
