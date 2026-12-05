// ================================================================
// HTTP: кто вызывает API (заголовок x-user-id -> права пользователя)
// ================================================================

import { DomainError, errorCodes } from '../domain/errors.ts';
import type { ReservationSystem } from '../application/contracts.ts';
import type { Actor } from '../application/contracts.ts';
import type { IncomingMessage } from 'node:http';

const header = (request: IncomingMessage, name: string): string | null => {
  const value = request.headers[name];
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0].trim();
  return null;
};

/**
 * Аутентификация по заголовку x-user-id. Для локального сервиса и демо этого
 * достаточно; в реальном сервисе здесь подменяется проверка токена.
 */
export const resolveActor = (system: ReservationSystem, request: IncomingMessage): Actor => {
  const userId = header(request, 'x-user-id');
  if (userId === null) {
    throw new DomainError(errorCodes.UNAUTHORIZED, 'Missing x-user-id header');
  }
  const user = system.getUser(userId);
  if (!user) {
    throw new DomainError(errorCodes.UNAUTHORIZED, `Unknown user '${userId}'`);
  }
  return { userId: user.id, permissions: user.permissions };
};

/**
 * Вариант для маршрута начальной регистрации: неизвестный или отсутствующий
 * пользователь даёт актора без прав, а не ошибку.
 */
export const optionalActor = (system: ReservationSystem, request: IncomingMessage): Actor => {
  const userId = header(request, 'x-user-id');
  if (userId === null) return { userId: '', permissions: [] };
  const user = system.getUser(userId);
  return user === null ? { userId: '', permissions: [] } : { userId: user.id, permissions: user.permissions };
};