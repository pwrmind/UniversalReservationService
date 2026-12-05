// ================================================================
// ДОМЕН: публичные типы (только типы — модуль не имеет рантайма)
// ================================================================

import type { DomainError } from './errors.ts';

export type ResourceId = string;
export type UserId = string;
export type ReservationId = string;
export type Timestamp = number;

export type ResourceType =
  | 'role'
  | 'spotlight'
  | 'meeting-room'
  | 'workspace'
  | 'taxi'
  | (string & {});

export interface Resource {
  id: ResourceId;
  type: ResourceType;
  name: string;
  description?: string;
  metadata: Record<string, unknown>;
  isActive: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface User {
  id: UserId;
  email: string;
  name: string;
  permissions: string[];
  metadata: Record<string, unknown>;
}

export interface TimeSlot {
  start: Timestamp;
  end: Timestamp;
}

/** Полуоткрытый диапазон выборки: [from, to). */
export interface TimeRange {
  from: Timestamp;
  to: Timestamp;
}

export interface RecurrenceRule {
  frequency: 'daily' | 'weekly' | 'monthly';
  interval: number;
  daysOfWeek?: number[];
  endDate?: Timestamp;
  occurrences?: number;
}

export type ReservationStatus = 'pending' | 'confirmed' | 'active' | 'completed' | 'cancelled';
export type ReservationPriority = 'low' | 'medium' | 'high' | 'critical';

export const RESERVATION_STATUSES: readonly ReservationStatus[] = [
  'pending',
  'confirmed',
  'active',
  'completed',
  'cancelled'
];

export const RESERVATION_PRIORITIES: readonly ReservationPriority[] = [
  'low',
  'medium',
  'high',
  'critical'
];

export interface Reservation {
  id: ReservationId;
  resourceId: ResourceId;
  userId: UserId;
  timeSlot: TimeSlot;
  recurrenceRule?: RecurrenceRule;
  /** Заполняется у всех участников серии, созданной по правилу повторения. */
  seriesId?: ReservationId;
  status: ReservationStatus;
  priority: ReservationPriority;
  purpose: string;
  metadata: Record<string, unknown>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// --- Функциональные и обёрточные типы ---

export type Result<T, E = DomainError> =
  | { success: true; value: T }
  | { success: false; error: E };

export type Option<T> = T | null;
export type Predicate<T> = (item: T) => boolean;
export type Comparator<T> = (a: T, b: T) => number;
export type UnaryFunction<T, R> = (arg: T) => R;
export type BinaryFunction<T, U, R> = (arg1: T, arg2: U) => R;
export type TernaryFunction<T, U, V, R> = (arg1: T, arg2: U, arg3: V) => R;

// --- События ---

export const RESERVATION_EVENT_TYPES = [
  'reservation_created',
  'reservation_updated',
  'reservation_cancelled',
  'reservation_confirmed',
  'reservation_completed'
] as const;

export type ReservationEventType = (typeof RESERVATION_EVENT_TYPES)[number];

export interface ReservationEvent {
  type: ReservationEventType;
  reservationId: ReservationId;
  userId: UserId;
  resourceId: ResourceId;
  timestamp: Timestamp;
  metadata: Record<string, unknown>;
}

export type ReservationEventHandler = (event: ReservationEvent) => void;
export type Unsubscribe = () => void;

// --- Входные DTO (служебные поля генерирует фасад) ---

export type CreateResourceInput = Omit<Resource, 'id' | 'createdAt' | 'updatedAt' | 'description' | 'metadata'> & {
  description?: string;
  metadata?: Record<string, unknown>;
};

export type CreateUserInput = Omit<User, 'id' | 'metadata'> & {
  metadata?: Record<string, unknown>;
};

export type CreateReservationInput = Omit<
  Reservation,
  'id' | 'createdAt' | 'updatedAt' | 'seriesId' | 'status' | 'priority' | 'metadata' | 'recurrenceRule'
> & {
  status?: ReservationStatus;
  priority?: ReservationPriority;
  metadata?: Record<string, unknown>;
  recurrenceRule?: RecurrenceRule;
};

// --- Коды прав (используются HTTP-слоем для авторизации маршрутов) ---

export const Permissions = {
  ManageResources: 'manage_resources',
  ManageUsers: 'manage_users',
  CreateReservation: 'create_reservation',
  CancelReservation: 'cancel_reservation',
  ViewReservations: 'view_reservations'
} as const;

export type Permission = (typeof Permissions)[keyof typeof Permissions];