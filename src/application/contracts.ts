// ================================================================
// ПРИЛОЖЕНИЕ: контракт фасада — единственная точка входа для HTTP-слоя
// ================================================================

import type {
  CreateReservationInput,
  CreateResourceInput,
  CreateUserInput,
  Option,
  Predicate,
  Result,
  Reservation,
  ReservationEvent,
  ReservationEventType,
  ReservationId,
  ReservationStatus,
  Resource,
  ResourceId,
  TimeRange,
  TimeSlot,
  Unsubscribe,
  User,
  UserId
} from '../domain/types.ts';

// TimeRange — значение домена; реэкспорт держит контракт самодостаточным.
export type { TimeRange };

export interface ReservationSystem {
  // --- Ресурсы ---
  createResource(input: CreateResourceInput): Result<Resource>;
  updateResource(id: ResourceId, updates: Partial<Resource>): Result<Resource>;
  getResource(id: ResourceId): Option<Resource>;
  listResources(filter?: Predicate<Resource>): Resource[];
  activateResource(id: ResourceId): Result<Resource>;
  deactivateResource(id: ResourceId): Result<Resource>;

  // --- Пользователи ---
  createUser(input: CreateUserInput): Result<User>;
  updateUser(id: UserId, updates: Partial<User>): Result<User>;
  getUser(id: UserId): Option<User>;
  listUsers(filter?: Predicate<User>): User[];

  // --- Бронирования ---
  createReservation(input: CreateReservationInput, actor: Actor): Result<Reservation[]>;
  updateReservation(
    id: ReservationId,
    updates: Partial<Reservation>,
    actor: Actor
  ): Result<Reservation>;
  cancelReservation(id: ReservationId, reason: string, actor: Actor): Result<Reservation>;
  changeStatus(id: ReservationId, status: ReservationStatus, actor: Actor): Result<Reservation>;
  getReservation(id: ReservationId): Option<Reservation>;
  listReservations(filter?: Predicate<Reservation>): Reservation[];
  findReservationsByResource(resourceId: ResourceId, range: TimeRange): Reservation[];
  findReservationsByUser(userId: UserId, range: TimeRange): Reservation[];
  checkAvailability(resourceId: ResourceId, slot: TimeSlot): Result<boolean>;

  // --- События ---
  onReservationEvent(type: ReservationEventType, handler: (event: ReservationEvent) => void): Unsubscribe;

  // --- Интроспекция ---
  stats(): SystemStats;
}

export interface Actor {
  userId: UserId;
  permissions: readonly string[];
}

export interface SystemStats {
  resources: number;
  users: number;
  reservations: number;
  byStatus: Record<ReservationStatus, number>;
}