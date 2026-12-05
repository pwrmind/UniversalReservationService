// ================================================================
// HTTP: проверки прав для маршрутов (брошивают DomainError -> код ответа)
// ================================================================

import { DomainError, errorCodes } from '../domain/errors.ts';
import type { Actor } from '../application/contracts.ts';

export const requirePermission = (actor: Actor, permission: string): void => {
  if (!actor.permissions.includes(permission)) {
    throw new DomainError(errorCodes.FORBIDDEN, `Missing permission: ${permission}`);
  }
};

export const requireStringQuery = (
  context: { query: URLSearchParams },
  name: string
): string => {
  const value = context.query.get(name);
  if (value === null || value.trim() === '') {
    throw new DomainError(errorCodes.VALIDATION, `Query parameter '${name}' is required`);
  }
  return value;
};

/** Чужие брони видны только держателю view_reservations. */
export const assertVisible = (actor: Actor, reservations: readonly { userId: string }[]): void => {
  if (actor.permissions.includes('view_reservations')) return;
  if (reservations.some(item => item.userId !== actor.userId)) {
    throw new DomainError(errorCodes.FORBIDDEN, 'Not your reservation');
  }
};

export const requireNumberParam = (
  value: string | null,
  name: string
): number => {
  if (value === null || value.trim() === '') {
    throw new DomainError(errorCodes.VALIDATION, `Query parameter '${name}' is required`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new DomainError(errorCodes.VALIDATION, `Query parameter '${name}' must be a number`);
  }
  return parsed;
};