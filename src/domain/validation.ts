// ================================================================
// ДОМЕН: чистые проверки и утилиты (без состояния)
// Каждая функция возвращает текст ошибки или null — это даёт
// клиенту API понятное сообщение вместо boolean.
// ================================================================

import type {
  CreateReservationInput,
  CreateResourceInput,
  CreateUserInput,
  RecurrenceRule,
  ReservationPriority,
  ReservationStatus,
  TimeRange,
  TimeSlot
} from './types.ts';
import { RESERVATION_PRIORITIES, RESERVATION_STATUSES } from './types.ts';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const generateId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 11);

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export const timeSlotsOverlap = (a: TimeSlot, b: TimeSlot): boolean =>
  a.start < b.end && a.end > b.start;

/** Пересечение слота с диапазоном выборки; концы совпадают — не пересечение. */
export const overlapsRange = (slot: TimeSlot, range: TimeRange): boolean =>
  slot.start < range.to && slot.end > range.from;

export const validateTimeSlot = (slot: TimeSlot | undefined | null): string | null => {
  if (!slot || typeof slot.start !== 'number' || typeof slot.end !== 'number') {
    return 'timeSlot must be an object with numeric start and end';
  }
  if (!Number.isFinite(slot.start) || !Number.isFinite(slot.end)) {
    return 'timeSlot values must be finite numbers (epoch milliseconds)';
  }
  if (slot.start >= slot.end) {
    return 'timeSlot.start must be earlier than timeSlot.end';
  }
  return null;
};

export const validateResourceInput = (input: unknown): string | null => {
  if (!input || typeof input !== 'object') return 'Resource payload must be an object';
  const candidate = input as CreateResourceInput;
  if (!isNonEmptyString(candidate.name)) return 'Resource name is required';
  if (!isNonEmptyString(candidate.type)) return 'Resource type is required';
  if (typeof candidate.isActive !== 'boolean') return 'Resource isActive must be a boolean';
  return null;
};

export const validateUserInput = (input: unknown): string | null => {
  if (!input || typeof input !== 'object') return 'User payload must be an object';
  const candidate = input as CreateUserInput;
  if (!isNonEmptyString(candidate.email)) return 'User email is required';
  if (!EMAIL_PATTERN.test(candidate.email)) return 'User email is not valid';
  if (!isNonEmptyString(candidate.name)) return 'User name is required';
  if (!Array.isArray(candidate.permissions)) return 'User permissions must be an array';
  return null;
};

export const isReservationStatus = (value: unknown): value is ReservationStatus =>
  typeof value === 'string' && RESERVATION_STATUSES.includes(value as ReservationStatus);

export const isReservationPriority = (value: unknown): value is ReservationPriority =>
  typeof value === 'string' && RESERVATION_PRIORITIES.includes(value as ReservationPriority);

export const validateRecurrenceRule = (rule: RecurrenceRule | undefined): string | null => {
  if (rule === undefined) return null;
  if (!rule || typeof rule !== 'object') return 'recurrenceRule must be an object';
  if (!['daily', 'weekly', 'monthly'].includes(rule.frequency)) {
    return 'recurrenceRule.frequency must be daily, weekly or monthly';
  }
  if (
    typeof rule.interval !== 'number' ||
    !Number.isInteger(rule.interval) ||
    rule.interval < 1
  ) {
    return 'recurrenceRule.interval must be a positive integer';
  }
  if (rule.daysOfWeek !== undefined) {
    if (!Array.isArray(rule.daysOfWeek) || rule.daysOfWeek.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
      return 'recurrenceRule.daysOfWeek must be an array of integers 0..6 (0 = Sunday)';
    }
  }
  if (rule.occurrences !== undefined) {
    if (!Number.isInteger(rule.occurrences) || rule.occurrences < 1 || rule.occurrences > 366) {
      return 'recurrenceRule.occurrences must be an integer between 1 and 366';
    }
  }
  if (rule.endDate !== undefined && (typeof rule.endDate !== 'number' || !Number.isFinite(rule.endDate))) {
    return 'recurrenceRule.endDate must be epoch milliseconds';
  }
  return null;
};

export const validateReservationInput = (input: unknown): string | null => {
  if (!input || typeof input !== 'object') return 'Reservation payload must be an object';
  const candidate = input as CreateReservationInput;
  if (!isNonEmptyString(candidate.resourceId)) return 'resourceId is required';
  if (!isNonEmptyString(candidate.userId)) return 'userId is required';
  if (!isNonEmptyString(candidate.purpose)) return 'purpose is required';

  const slotError = validateTimeSlot(candidate.timeSlot);
  if (slotError) return slotError;

  if (candidate.status !== undefined && !isReservationStatus(candidate.status)) {
    return `status must be one of: ${RESERVATION_STATUSES.join(', ')}`;
  }
  if (candidate.priority !== undefined && !isReservationPriority(candidate.priority)) {
    return `priority must be one of: ${RESERVATION_PRIORITIES.join(', ')}`;
  }
  return validateRecurrenceRule(candidate.recurrenceRule);
};

/** Разрешённые переходы статусов; из любого состояния можно отменить бронь. */
const ALLOWED_TRANSITIONS: Readonly<Record<ReservationStatus, readonly ReservationStatus[]>> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['active', 'completed', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

export const canTransition = (from: ReservationStatus, to: ReservationStatus): boolean =>
  from === to || (from !== 'cancelled' && ALLOWED_TRANSITIONS[from].includes(to));

/** Не даёт перезаписать идентификаторы и служебные отметки времени. */
export const stripSystemFields = <T extends object>(updates: T): Omit<T, 'id' | 'createdAt'> => {
  const { id: _id, createdAt: _createdAt, ...rest } = updates as Record<string, unknown> & T;
  return rest as Omit<T, 'id' | 'createdAt'>;
};