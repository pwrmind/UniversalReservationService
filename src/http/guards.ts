// ================================================================
// HTTP: проверки прав и query-параметров (брошивают DomainError -> код ответа)
// ================================================================

import { DomainError, errorCodes } from '../domain/errors.ts';
import type { Actor } from '../application/contracts.ts';
import { Permissions } from '../domain/types.ts';

export const requirePermission = (actor: Actor, permission: string): void => {
  if (!actor.permissions.includes(permission)) {
    throw new DomainError(errorCodes.FORBIDDEN, `Missing permission: ${permission}`);
  }
};

/** Чужие брони видны только держателю view_reservations. */
export const assertVisible = (
  actor: Actor,
  reservations: readonly { userId: string }[]
): void => {
  if (actor.permissions.includes(Permissions.ViewReservations)) return;
  if (reservations.some(item => item.userId !== actor.userId)) {
    throw new DomainError(errorCodes.FORBIDDEN, 'Not your reservation');
  }
};

const requireRaw = (query: URLSearchParams, name: string): string => {
  const value = query.get(name);
  if (value === null || value.trim() === '') {
    throw new DomainError(errorCodes.VALIDATION, `Query parameter '${name}' is required`);
  }
  return value;
};

export const requireStringQuery = (query: URLSearchParams, name: string): string =>
  requireRaw(query, name);

export const requireNumberQuery = (query: URLSearchParams, name: string): number => {
  const parsed = Number(requireRaw(query, name));
  if (!Number.isFinite(parsed)) {
    throw new DomainError(errorCodes.VALIDATION, `Query parameter '${name}' must be a number`);
  }
  return parsed;
};