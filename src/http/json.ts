// ================================================================
// HTTP: разбор и отправка JSON (без внешних зависимостей)
// ================================================================

import type { IncomingMessage, ServerResponse } from 'node:http';
import { errorCodes } from '../domain/errors.ts';

export const MAX_BODY_BYTES = 64 * 1024;

export class RequestBodyError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'RequestBodyError';
    this.status = status;
    this.code = code;
  }
}

export const sendJson = (
  response: ServerResponse,
  status: number,
  payload: unknown
): void => {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store'
  });
  response.end(body);
};

export const sendError = (
  response: ServerResponse,
  status: number,
  code: string,
  message: string
): void => {
  sendJson(response, status, { error: { code, message } });
};

export const readJsonBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new RequestBodyError(
        `Request body exceeds ${MAX_BODY_BYTES} bytes`,
        413,
        errorCodes.VALIDATION
      );
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw === '') return {};

  try {
    return JSON.parse(raw);
  } catch {
    throw new RequestBodyError('Request body is not valid JSON', 400, errorCodes.VALIDATION);
  }
};

/**
 * Тело запроса как объект: массивы и скаляры отклоняются здесь, чтобы
 * маршрутам не приходилось проверять форму полезной нагрузки.
 */
export const readJsonObject = async (
  request: IncomingMessage
): Promise<Record<string, unknown>> => {
  const body = await readJsonBody(request);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestBodyError('Request body must be a JSON object', 400, errorCodes.VALIDATION);
  }
  return body as Record<string, unknown>;
};