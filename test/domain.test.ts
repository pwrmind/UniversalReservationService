// ================================================================
// ТЕСТЫ домена: повторения, переходы статусов, проверки
// ================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  canTransition,
  overlapsRange,
  timeSlotsOverlap,
  validateRecurrenceRule,
  validateTimeSlot
} from '../src/domain/validation.ts';
import { expandRecurrence, overlapsAny } from '../src/domain/recurrence.ts';
import { EventBus } from '../src/domain/events.ts';
import type { RecurrenceRule, TimeSlot } from '../src/domain/types.ts';

const HOUR = 60 * 60 * 1000;
const base: TimeSlot = { start: Date.UTC(2026, 0, 5, 10), end: Date.UTC(2026, 0, 5, 11) };
const NOW = Date.UTC(2026, 0, 5, 0);

test('expandRecurrence: daily rule produces the requested number of occurrences', () => {
  const rule: RecurrenceRule = { frequency: 'daily', interval: 1, occurrences: 4 };
  const slots = expandRecurrence(rule, base, NOW);
  assert.equal(slots.length, 4);
  assert.equal(slots[0]?.start, base.start);
  assert.equal(slots[1]?.start, base.start + 24 * HOUR);
  assert.equal(slots[3]?.end, base.start + 3 * 24 * HOUR + HOUR);
});

test('expandRecurrence: weekly rule honours daysOfWeek', () => {
  const rule: RecurrenceRule = { frequency: 'weekly', interval: 1, daysOfWeek: [1, 3], occurrences: 3 };
  const slots = expandRecurrence(rule, base, NOW);
  assert.ok(slots.length >= 3);
  for (const slot of slots.slice(1)) {
    assert.ok([1, 3].includes(new Date(slot.start).getDay()));
  }
});

test('expandRecurrence: monthly rule does not overflow the month', () => {
  const jan31: TimeSlot = { start: Date.UTC(2026, 0, 31, 10), end: Date.UTC(2026, 0, 31, 11) };
  const rule: RecurrenceRule = { frequency: 'monthly', interval: 1, occurrences: 3 };
  const slots = expandRecurrence(rule, jan31, Date.UTC(2026, 0, 1));
  assert.equal(slots.length, 3);
  assert.equal(new Date(slots[1]?.start ?? 0).getMonth(), 1);
  assert.equal(new Date(slots[1]?.start ?? 0).getDate(), 28);
});

test('expandRecurrence: endDate cuts the series and past slots are dropped', () => {
  const rule: RecurrenceRule = { frequency: 'daily', interval: 1, occurrences: 10, endDate: base.start + 2 * 24 * HOUR };
  const slots = expandRecurrence(rule, base, NOW);
  assert.equal(slots.length, 3);

  const past: TimeSlot = { start: NOW - 5 * HOUR, end: NOW - 4 * HOUR };
  const fromPast = expandRecurrence({ frequency: 'daily', interval: 1, occurrences: 3 }, past, NOW);
  assert.equal(fromPast.length, 2);
  assert.ok(fromPast.every(slot => slot.start > NOW));
});

test('expandRecurrence: rejects malformed rules instead of looping forever', () => {
  // Невалидная частота приходит из внешнего API, поэтому проверяется приведением типа.
  assert.equal(validateRecurrenceRule({ frequency: 'hourly', interval: 1 } as unknown as RecurrenceRule), 'recurrenceRule.frequency must be daily, weekly or monthly');
  assert.equal(validateRecurrenceRule({ frequency: 'daily', interval: 0 }), 'recurrenceRule.interval must be a positive integer');
  assert.equal(validateRecurrenceRule({ frequency: 'daily', interval: 1, occurrences: 5000 }), 'recurrenceRule.occurrences must be an integer between 1 and 366');
  assert.equal(validateRecurrenceRule(undefined), null);
});

test('expandRecurrence: occurrences ceiling is enforced', () => {
  const slots = expandRecurrence({ frequency: 'daily', interval: 1, occurrences: 500 }, base, NOW);
  assert.equal(slots.length, 366);
});

test('timeSlotsOverlap / overlapsAny: half-open interval semantics', () => {
  const slot: TimeSlot = { start: 100, end: 200 };
  assert.equal(timeSlotsOverlap(slot, { start: 200, end: 300 }), false);
  assert.equal(timeSlotsOverlap(slot, { start: 199, end: 300 }), true);
  assert.equal(overlapsAny([{ start: 0, end: 100 }], slot), false);
  assert.equal(overlapsAny([{ start: 150, end: 250 }], slot), true);
});

test('overlapsRange: half-open range intersection', () => {
  const slot: TimeSlot = { start: 100, end: 200 };
  assert.equal(overlapsRange(slot, { from: 200, to: 300 }), false);
  assert.equal(overlapsRange(slot, { from: 0, to: 100 }), false);
  assert.equal(overlapsRange(slot, { from: 150, to: 250 }), true);
  assert.equal(overlapsRange(slot, { from: 0, to: 10_000 }), true);
});

test('validateTimeSlot: rejects non-numeric and inverted ranges', () => {
  assert.equal(validateTimeSlot(null), 'timeSlot must be an object with numeric start and end');
  assert.equal(validateTimeSlot({ start: 5, end: 5 }), 'timeSlot.start must be earlier than timeSlot.end');
  assert.equal(validateTimeSlot({ start: 10, end: 5 }), 'timeSlot.start must be earlier than timeSlot.end');
  assert.equal(validateTimeSlot(base), null);
});

test('canTransition: follows the documented state machine', () => {
  assert.equal(canTransition('pending', 'confirmed'), true);
  assert.equal(canTransition('pending', 'completed'), false);
  assert.equal(canTransition('confirmed', 'cancelled'), true);
  assert.equal(canTransition('cancelled', 'pending'), false);
  assert.equal(canTransition('completed', 'cancelled'), false);
  assert.equal(canTransition('pending', 'pending'), true);
});

test('EventBus: isolates failing subscribers and supports unsubscribe', () => {
  const bus = new EventBus();
  const seen: string[] = [];
  const unsubscribe = bus.subscribe('reservation_created', () => {
    throw new Error('boom');
  });
  bus.subscribe('reservation_created', event => seen.push(event.reservationId));

  bus.publish({
    type: 'reservation_created',
    reservationId: 'r1',
    userId: 'u1',
    resourceId: 'res1',
    timestamp: 1,
    metadata: {}
  });
  assert.deepEqual(seen, ['r1']);

  unsubscribe();
  unsubscribe();
  // Падающий подписчик удалён, рабочий остался.
  assert.equal(bus.listenerCount('reservation_created'), 1);
  bus.publish({
    type: 'reservation_created',
    reservationId: 'r2',
    userId: 'u1',
    resourceId: 'res1',
    timestamp: 2,
    metadata: {}
  });
  assert.deepEqual(seen, ['r1', 'r2']);
});