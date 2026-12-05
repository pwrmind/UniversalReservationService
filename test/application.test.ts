// ================================================================
// ТЕСТЫ приложения: фасад бронирования (конфликты, серии, статусы, права)
// ================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createReservationSystem } from '../src/application/reservationSystem.ts';
import type { Actor } from '../src/application/contracts.ts';
import { Permissions } from '../src/domain/types.ts';

const DAY = 24 * 60 * 60 * 1000;
const FIXED_NOW = Date.UTC(2026, 0, 5, 9);

const setup = () => {
  const system = createReservationSystem({ now: () => FIXED_NOW });
  const admin: Actor = {
    userId: 'admin',
    permissions: Object.values(Permissions)
  };
  const user = system.createUser({ email: 'Guest@Example.com', name: 'Guest', permissions: ['create_reservation'] });
  assert.equal(user.success, true);
  const userId = user.success ? user.value.id : '';

  // Владелец брони — тот же id, что уходит в actor, иначе срабатывает проверка владения.
  const owner: Actor = {
    userId,
    permissions: [Permissions.CreateReservation, Permissions.CancelReservation]
  };

  const resource = system.createResource({ type: 'meeting-room', name: 'Room 1', isActive: true, metadata: {} });
  assert.equal(resource.success, true);
  const resourceId = resource.success ? resource.value.id : '';

  const slot = { start: FIXED_NOW + DAY, end: FIXED_NOW + DAY + 60 * 60 * 1000 };
  return { system, admin, owner, userId, resourceId, slot };
};

test('createReservation: stores a pending reservation and emits an event', () => {
  const { system, admin, userId, resourceId, slot } = setup();
  const events: string[] = [];
  system.onReservationEvent('reservation_created', event => events.push(event.reservationId));

  const result = system.createReservation(
    { resourceId, userId, timeSlot: slot, purpose: 'Standup' },
    admin
  );
  assert.equal(result.success, true);
  const created = result.success ? result.value : [];
  assert.equal(created.length, 1);
  assert.equal(created[0]?.status, 'pending');
  assert.equal(created[0]?.seriesId, undefined);
  assert.deepEqual(events, created.map(item => item.id));
});

test('createReservation: rejects a missing permission', () => {
  const { system, userId, resourceId, slot } = setup();
  const result = system.createReservation(
    { resourceId, userId, timeSlot: slot, purpose: 'Nope' },
    { userId: 'anonymous', permissions: [] }
  );
  assert.equal(result.success, false);
  assert.equal(result.success === false && result.error.code, 'FORBIDDEN');
});

test('createReservation: rejects unknown resource, inactive resource and past slot', () => {
  const { system, admin, userId, resourceId, slot } = setup();
  const missing = system.createReservation(
    { resourceId: 'nope', userId, timeSlot: slot, purpose: 'x' },
    admin
  );
  assert.equal(missing.success === false && missing.error.code, 'NOT_FOUND');

  const past = system.createReservation(
    { resourceId, userId, timeSlot: { start: FIXED_NOW - DAY, end: FIXED_NOW - DAY + 1000 }, purpose: 'x' },
    admin
  );
  assert.equal(past.success, false);

  system.deactivateResource(resourceId);
  const inactive = system.createReservation(
    { resourceId, userId, timeSlot: slot, purpose: 'x' },
    admin
  );
  assert.equal(inactive.success === false && inactive.error.code, 'INVALID_STATE');
});

test('createReservation: overlapping slot of the same resource is a conflict', () => {
  const { system, admin, userId, resourceId, slot } = setup();
  const first = system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'A' }, admin);
  assert.equal(first.success, true);

  const overlap = system.createReservation(
    { resourceId, userId, timeSlot: { start: slot.start + 30 * 60 * 1000, end: slot.end + 30 * 60 * 1000 }, purpose: 'B' },
    admin
  );
  assert.equal(overlap.success === false && overlap.error.code, 'CONFLICT');

  const adjacent = system.createReservation(
    { resourceId, userId, timeSlot: { start: slot.end, end: slot.end + 60 * 60 * 1000 }, purpose: 'C' },
    admin
  );
  assert.equal(adjacent.success, true);

  const availability = system.checkAvailability(resourceId, { start: slot.start + 1000, end: slot.start + 2000 });
  assert.equal(availability.success === true && availability.value, false);
});

test('createReservation: cancelled reservation frees the slot', () => {
  const { system, admin, owner, userId, resourceId, slot } = setup();
  const first = system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'A' }, admin);
  const id = first.success ? first.value[0]?.id ?? '' : '';
  const cancelled = system.cancelReservation(id, 'no longer needed', owner);
  assert.equal(cancelled.success, true);

  const again = system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'B' }, admin);
  assert.equal(again.success, true);
});

test('createReservation: recurrence creates a series sharing seriesId', () => {
  const { system, admin, userId, resourceId } = setup();
  const result = system.createReservation(
    {
      resourceId,
      userId,
      timeSlot: { start: FIXED_NOW + DAY, end: FIXED_NOW + DAY + 60 * 60 * 1000 },
      purpose: 'Weekly sync',
      recurrenceRule: { frequency: 'weekly', interval: 1, daysOfWeek: [1], occurrences: 3 }
    },
    admin
  );
  assert.equal(result.success, true);
  const items = result.success ? result.value : [];
  assert.equal(items.length, 3);
  assert.equal(new Set(items.map(item => item.seriesId)).size, 1);
  assert.ok(items[0]?.seriesId);

  const bySeries = system.listReservations(item => item.seriesId === items[0]?.seriesId);
  assert.equal(bySeries.length, 3);
});

test('createReservation: series conflicts with an existing booking are reported', () => {
  const { system, admin, userId, resourceId } = setup();
  const start = FIXED_NOW + 3 * DAY;
  const blocker = system.createReservation(
    { resourceId, userId, timeSlot: { start, end: start + 60 * 60 * 1000 }, purpose: 'Blocker' },
    admin
  );
  assert.equal(blocker.success, true);

  const series = system.createReservation(
    {
      resourceId,
      userId,
      timeSlot: { start, end: start + 60 * 60 * 1000 },
      purpose: 'Daily',
      recurrenceRule: { frequency: 'daily', interval: 1, occurrences: 3 }
    },
    admin
  );
  assert.equal(series.success === false && series.error.code, 'CONFLICT');
  assert.equal(system.listReservations().length, 1);
});

test('changeStatus: enforces the state machine and ownership rules', () => {
  const { system, admin, owner, userId, resourceId, slot } = setup();
  const created = system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'A' }, admin);
  const id = created.success ? created.value[0]?.id ?? '' : '';

  const illegal = system.changeStatus(id, 'completed', admin);
  assert.equal(illegal.success === false && illegal.error.code, 'INVALID_STATE');

  const confirmed = system.changeStatus(id, 'confirmed', admin);
  assert.equal(confirmed.success, true);
  assert.equal(confirmed.success === true && confirmed.value.status, 'confirmed');

  const stranger = system.changeStatus(id, 'cancelled', { userId: 'intruder', permissions: [Permissions.CancelReservation] });
  assert.equal(stranger.success, false);

  const cancelled = system.changeStatus(id, 'cancelled', owner);
  assert.equal(cancelled.success, true);

  const afterCancel = system.changeStatus(id, 'confirmed', admin);
  assert.equal(afterCancel.success === false && afterCancel.error.code, 'INVALID_STATE');
});

test('updateReservation: keeps identity fields and re-checks conflicts', () => {
  const { system, admin, userId, resourceId, slot } = setup();
  const created = system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'A' }, admin);
  const id = created.success ? created.value[0]?.id ?? '' : '';

  const patched = system.updateReservation(id, { purpose: 'Renamed', createdAt: 0, id: 'hacked' }, admin);
  assert.equal(patched.success, true);
  assert.equal(patched.success === true && patched.value.id, id);
  assert.notEqual(patched.success === true && patched.value.createdAt, 0);

  const second = system.createReservation(
    { resourceId, userId, timeSlot: { start: slot.end, end: slot.end + 60 * 60 * 1000 }, purpose: 'B' },
    admin
  );
  assert.equal(second.success, true);
  const secondId = second.success ? second.value[0]?.id ?? '' : '';

  const collision = system.updateReservation(secondId, { timeSlot: slot }, admin);
  assert.equal(collision.success === false && collision.error.code, 'CONFLICT');
});

test('range queries: overlap semantics instead of endpoint comparison', () => {
  const { system, admin, userId, resourceId, slot } = setup();
  system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'A' }, admin);

  const range = { from: slot.start + 1000, to: slot.end + 2000 };
  assert.equal(system.findReservationsByResource(resourceId, range).length, 1);
  assert.equal(system.findReservationsByUser(userId, { from: slot.end + 5000, to: slot.end + 9000 }).length, 0);
});

test('stats: aggregates reservations by status', () => {
  const { system, admin, userId, resourceId, slot } = setup();
  system.createReservation({ resourceId, userId, timeSlot: slot, purpose: 'A' }, admin);
  const stats = system.stats();
  assert.equal(stats.resources, 1);
  assert.equal(stats.users, 1);
  assert.equal(stats.reservations, 1);
  assert.equal(stats.byStatus.pending, 1);
});

test('facade is frozen and stores are not reachable from outside', () => {
  const { system } = setup();
  assert.equal(Object.isFrozen(system), true);
  assert.equal('resourcesStore' in system, false);
});