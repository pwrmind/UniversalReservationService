// ================================================================
// ДОМЕН: типизированные ошибки
// HTTP-слой переводит их в коды ответов, не зная сообщений домена.
// ================================================================

export const errorCodes = {
  VALIDATION: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  BAD_STATE: 'INVALID_STATE',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN'
} as const;

export type ErrorCode = (typeof errorCodes)[keyof typeof errorCodes];

export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export const ok = <T>(value: T): { success: true; value: T } => ({ success: true, value });

export const fail = <E>(error: E): { success: false; error: E } => ({
  success: false,
  error
});