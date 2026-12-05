// ================================================================
// HTTP: перевод доменных ошибок в коды ответов транспорта
// ================================================================

import { DomainError, errorCodes } from '../domain/errors.ts';

const STATUS_BY_CODE: Readonly<Record<string, number>> = {
  [errorCodes.VALIDATION]: 400,
  [errorCodes.NOT_FOUND]: 404,
  [errorCodes.CONFLICT]: 409,
  [errorCodes.BAD_STATE]: 409,
  [errorCodes.UNAUTHORIZED]: 401,
  [errorCodes.FORBIDDEN]: 403
};

export interface HttpError {
  status: number;
  code: string;
  message: string;
}

export const toHttpError = (error: unknown): HttpError => {
  if (error instanceof DomainError) {
    return { status: STATUS_BY_CODE[error.code] ?? 400, code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { status: 500, code: 'INTERNAL_ERROR', message: error.message };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Unexpected error' };
};