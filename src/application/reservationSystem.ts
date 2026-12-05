// ================================================================
// ПРИЛОЖЕНИЕ: реализация фасада бронирования
// Всё изменяемое состояние — приватное, наружу отдаются только DTO.
// ================================================================

import { DomainError, errorCodes, fail, ok } from '../domain/errors.ts';
import { EventBus } from '../domain/events.ts';
import { expandRecurrence, overlapsAny } from '../domain/recurrence.ts';
import {
  canTransition,
  generateId,
  isReservationStatus,
  overlapsRange,
  stripSystemFields,
  validateRecurrenceRule,
  validateReservationInput,
  validateResourceInput,
  validateTimeSlot,
  validateUserInput
} from '../domain/validation.ts';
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
import { Permissions, RESERVATION_STATUSES } from '../domain/types.ts';
import type { Actor, ReservationSystem, SystemStats } from './contracts.ts';

export interface ReservationSystemDeps {
  /** Подменяемые часы: нужны тестам и детерминированным сценариям. */
  now?: () => number;
}

const TERMINAL_STATUSES: readonly ReservationStatus[] = ['completed', 'cancelled'];

const filterAll = <T>(items: Iterable<T>, filter?: Predicate<T>): T[] =>
  [...items].filter(item => (filter ? filter(item) : true));

export const createReservationSystem = (
  deps: ReservationSystemDeps = {}
): ReservationSystem => {
  const clock = deps.now ?? (() => Date.now());

  const resourcesStore = new Map<ResourceId, Resource>();
  const usersStore = new Map<UserId, User>();
  const reservationsStore = new Map<ReservationId, Reservation>();
  const bus = new EventBus();

  const invalid = (message: string): Result<never> =>
    fail(new DomainError(errorCodes.VALIDATION, message));
  const missing = (entity: string, id: string): Result<never> =>
    fail(new DomainError(errorCodes.NOT_FOUND, `${entity} '${id}' not found`));
  const forbidden = (message: string): Result<never> =>
    fail(new DomainError(errorCodes.FORBIDDEN, message));

  const requirePermission = (actor: Actor, permission: string): Result<never> | null =>
    actor.permissions.includes(permission) ? null : forbidden(`Missing permission: ${permission}`);

  const validatePayload = (input: unknown, validator: (value: unknown) => string | null): Result<never> | null => {
    const message = validator(input);
    return message === null ? null : invalid(message);
  };

  // --- Ресурсы ---

  const createResource = (input: CreateResourceInput): Result<Resource> => {
    const rejected = validatePayload(input, validateResourceInput);
    if (rejected) return rejected;

    const timestamp = clock();
    const resource: Resource = {
      id: generateId(),
      type: input.type,
      name: input.name.trim(),
      ...(input.description === undefined ? {} : { description: input.description.trim() }),
      metadata: { ...(input.metadata ?? {}) },
      isActive: input.isActive,
      createdAt: timestamp,
      updatedAt: timestamp
    };
    resourcesStore.set(resource.id, resource);
    return ok(resource);
  };

  const updateResource = (id: ResourceId, updates: Partial<Resource>): Result<Resource> => {
    const current = resourcesStore.get(id);
    if (!current) return missing('Resource', id);
    const patch = stripSystemFields(updates);
    if (patch.isActive !== undefined && typeof patch.isActive !== 'boolean') {
      return invalid('Resource isActive must be a boolean');
    }
    if (patch.name !== undefined && (typeof patch.name !== 'string' || patch.name.trim() === '')) {
      return invalid('Resource name must be a non-empty string');
    }
    const updated: Resource = {
      ...current,
      ...patch,
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: clock()
    };
    resourcesStore.set(id, updated);
    return ok(updated);
  };

  const getResource = (id: ResourceId): Option<Resource> => resourcesStore.get(id) ?? null;

  const listResources = (filter?: Predicate<Resource>): Resource[] =>
    filterAll(resourcesStore.values(), filter);

  const setResourceActive = (id: ResourceId, isActive: boolean): Result<Resource> => {
    const current = resourcesStore.get(id);
    if (!current) return missing('Resource', id);
    const updated: Resource = { ...current, isActive, updatedAt: clock() };
    resourcesStore.set(id, updated);
    return ok(updated);
  };

  // --- Пользователи ---

  const createUser = (input: CreateUserInput): Result<User> => {
    const rejected = validatePayload(input, validateUserInput);
    if (rejected) return rejected;

    const user: User = {
      id: generateId(),
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      permissions: [...new Set(input.permissions)],
      metadata: { ...(input.metadata ?? {}) }
    };
    usersStore.set(user.id, user);
    return ok(user);
  };

  const updateUser = (id: UserId, updates: Partial<User>): Result<User> => {
    const current = usersStore.get(id);
    if (!current) return missing('User', id);
    const patch = stripSystemFields(updates);
    const candidate: User = { ...current, ...patch, id: current.id };
    if (validateUserInput(candidate) !== null) return invalid('Invalid user payload');
    if (patch.permissions !== undefined && !Array.isArray(patch.permissions)) {
      return invalid('User permissions must be an array');
    }
    const updated: User = { ...candidate, permissions: [...new Set(candidate.permissions)] };
    usersStore.set(id, updated);
    return ok(updated);
  };

  const getUser = (id: UserId): Option<User> => usersStore.get(id) ?? null;

  const listUsers = (filter?: Predicate<User>): User[] => filterAll(usersStore.values(), filter);

  // --- Бронирования: вспомогательные шаги ---

  /** Все занятые интервалы ресурса с учётом развёрнутых повторов. */
  const occupiedSlots = (resourceId: ResourceId, excludeId?: ReservationId): TimeSlot[] => {
    const slots: TimeSlot[] = [];
    for (const reservation of reservationsStore.values()) {
      if (reservation.resourceId !== resourceId) continue;
      if (reservation.id === excludeId) continue;
      if (TERMINAL_STATUSES.includes(reservation.status)) continue;
      if (reservation.recurrenceRule) {
        slots.push(...expandRecurrence(reservation.recurrenceRule, reservation.timeSlot, clock()));
      } else {
        slots.push(reservation.timeSlot);
      }
    }
    return slots;
  };

  const isBusy = (resourceId: ResourceId, slot: TimeSlot, excludeId?: ReservationId): boolean =>
    overlapsAny(occupiedSlots(resourceId, excludeId), slot);

  const publish = (
    type: ReservationEventType,
    reservation: Reservation,
    metadata: Record<string, unknown> = {}
  ): void => {
    bus.publish({
      type,
      reservationId: reservation.id,
      userId: reservation.userId,
      resourceId: reservation.resourceId,
      timestamp: clock(),
      metadata
    });
  };

  const store = (reservation: Reservation): void => {
    reservationsStore.set(reservation.id, reservation);
  };

  // --- Бронирования ---

  const createReservation = (input: CreateReservationInput, actor: Actor): Result<Reservation[]> => {
    const denied = requirePermission(actor, Permissions.CreateReservation);
    if (denied) return denied;

    const rejected = validatePayload(input, validateReservationInput);
    if (rejected) return rejected;

    const resource = resourcesStore.get(input.resourceId);
    if (!resource) return missing('Resource', input.resourceId);
    if (!resource.isActive) {
      return fail(new DomainError(errorCodes.BAD_STATE, `Resource '${resource.id}' is inactive`));
    }
    if (!usersStore.has(input.userId)) return missing('User', input.userId);

    const rule = input.recurrenceRule;
    const ruleError = validateRecurrenceRule(rule);
    if (ruleError) return invalid(ruleError);

    // Бронь в прошлом не создаётся: иначе правило повторения без occurrences
    // развернулось бы в сотни уже прошедших интервалов.
    if (input.timeSlot.end <= clock()) {
      return invalid('timeSlot must end in the future');
    }

    const seriesId = rule ? generateId() : undefined;
    const occurrences = rule
      ? expandRecurrence(rule, input.timeSlot, clock())
      : [input.timeSlot];

    if (occurrences.length === 0) {
      return fail(
        new DomainError(errorCodes.VALIDATION, 'Recurrence produced no upcoming occurrences')
      );
    }

    const timestamp = clock();
    const created: Reservation[] = [];
    const conflicts: TimeSlot[] = [];

    for (const slot of occurrences) {
      if (isBusy(input.resourceId, slot)) {
        conflicts.push(slot);
        continue;
      }
      created.push({
        id: generateId(),
        resourceId: input.resourceId,
        userId: input.userId,
        timeSlot: { start: slot.start, end: slot.end },
        ...(rule ? { recurrenceRule: rule } : {}),
        ...(seriesId ? { seriesId } : {}),
        status: input.status ?? 'pending',
        priority: input.priority ?? 'medium',
        purpose: input.purpose.trim(),
        metadata: { ...(input.metadata ?? {}) },
        createdAt: timestamp,
        updatedAt: timestamp
      });
    }

    if (conflicts.length > 0) {
      const firstConflict = conflicts.at(0);
      return fail(
        new DomainError(
          errorCodes.CONFLICT,
          `Resource '${input.resourceId}' is already reserved for ${conflicts.length} of ${occurrences.length} requested slot(s); first conflict at ${new Date(firstConflict?.start ?? 0).toISOString()}`
        )
      );
    }

    for (const reservation of created) store(reservation);
    for (const reservation of created) {
      publish('reservation_created', reservation, {
        seriesId: seriesId ?? null,
        purpose: reservation.purpose
      });
    }
    return ok(created);
  };

  const updateReservation = (
    id: ReservationId,
    updates: Partial<Reservation>,
    actor: Actor
  ): Result<Reservation> => {
    const current = reservationsStore.get(id);
    if (!current) return missing('Reservation', id);

    const denied = requirePermission(actor, Permissions.ManageResources);
    if (denied) return denied;

    const patch = stripSystemFields(updates);
    const candidate: Reservation = {
      ...current,
      ...patch,
      id: current.id,
      createdAt: current.createdAt
    };
    if (validateReservationInput(candidate) !== null) return invalid('Invalid reservation payload');

    const nextSlot: TimeSlot = patch.timeSlot ?? current.timeSlot;
    const slotError = validateTimeSlot(nextSlot);
    if (slotError) return invalid(slotError);
    if (isBusy(candidate.resourceId, nextSlot, id)) {
      return fail(
        new DomainError(
          errorCodes.CONFLICT,
          `Slot overlaps an existing reservation of resource '${candidate.resourceId}'`
        )
      );
    }

    const updated: Reservation = { ...candidate, updatedAt: clock() };
    store(updated);
    publish('reservation_updated', updated, { changed: Object.keys(patch) });
    return ok(updated);
  };

  const transition = (
    id: ReservationId,
    status: ReservationStatus,
    actor: Actor,
    eventType: ReservationEventType
  ): Result<Reservation> => {
    const current = reservationsStore.get(id);
    if (!current) return missing('Reservation', id);
    if (!isReservationStatus(status)) return invalid(`status must be one of: ${RESERVATION_STATUSES.join(', ')}`);

    const isOwner = current.userId === actor.userId;
    const denied = requirePermission(actor, isOwner ? Permissions.CancelReservation : Permissions.ManageResources);
    if (denied) return denied;

    if (!canTransition(current.status, status)) {
      return fail(new DomainError(errorCodes.BAD_STATE, `Cannot move reservation from '${current.status}' to '${status}'`));
    }

    const updated: Reservation = { ...current, status, updatedAt: clock() };
    store(updated);
    publish(eventType, updated, { previousStatus: current.status });
    return ok(updated);
  };

  const changeStatus = (id: ReservationId, status: ReservationStatus, actor: Actor): Result<Reservation> => {
    const eventByStatus: Partial<Record<ReservationStatus, ReservationEventType>> = {
      confirmed: 'reservation_confirmed',
      completed: 'reservation_completed',
      cancelled: 'reservation_cancelled'
    };
    return transition(id, status, actor, eventByStatus[status] ?? 'reservation_updated');
  };

  const cancelReservation = (id: ReservationId, reason: string, actor: Actor): Result<Reservation> =>
    transition(id, 'cancelled', actor, 'reservation_cancelled');

  const getReservation = (id: ReservationId): Option<Reservation> => reservationsStore.get(id) ?? null;

  const listReservations = (filter?: Predicate<Reservation>): Reservation[] =>
    filterAll(reservationsStore.values(), filter);

  const findReservationsByResource = (resourceId: ResourceId, range: TimeRange): Reservation[] =>
    listReservations(item => item.resourceId === resourceId && overlapsRange(item.timeSlot, range));

  const findReservationsByUser = (userId: UserId, range: TimeRange): Reservation[] =>
    listReservations(item => item.userId === userId && overlapsRange(item.timeSlot, range));

  const checkAvailability = (resourceId: ResourceId, slot: TimeSlot): Result<boolean> => {
    const resource = resourcesStore.get(resourceId);
    if (!resource) return missing('Resource', resourceId);
    const slotError = validateTimeSlot(slot);
    if (slotError) return invalid(slotError);
    return ok(!isBusy(resourceId, slot));
  };

  // --- События ---

  const onReservationEvent = (
    type: ReservationEventType,
    handler: (event: ReservationEvent) => void
  ): Unsubscribe => bus.subscribe(type, handler);

  // --- Интроспекция ---

  const stats = (): SystemStats => {
    const byStatus = Object.fromEntries(RESERVATION_STATUSES.map(status => [status, 0])) as Record<
      ReservationStatus,
      number
    >;
    for (const reservation of reservationsStore.values()) byStatus[reservation.status] += 1;
    return {
      resources: resourcesStore.size,
      users: usersStore.size,
      reservations: reservationsStore.size,
      byStatus
    };
  };

  return Object.freeze({
    createResource,
    updateResource,
    getResource,
    listResources,
    activateResource: (id: ResourceId) => setResourceActive(id, true),
    deactivateResource: (id: ResourceId) => setResourceActive(id, false),
    createUser,
    updateUser,
    getUser,
    listUsers,
    createReservation,
    updateReservation,
    cancelReservation,
    changeStatus,
    getReservation,
    listReservations,
    findReservationsByResource,
    findReservationsByUser,
    checkAvailability,
    onReservationEvent,
    stats
  });
};