// ================================================================
// ДЕМО: сценарий из наброска, переведённый на новую модульную структуру
// Работает без HTTP — напрямую через фасад приложения.
// ================================================================

import { createReservationSystem } from '../src/application/reservationSystem.ts';
import { seedDemoData } from '../src/application/seed.ts';
import { Permissions } from '../src/domain/types.ts';
import type { Actor } from '../src/application/contracts.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const system = createReservationSystem();
seedDemoData(system);

const admin = system.listUsers().find(user => user.email === 'admin@example.com');
const guest = system.listUsers().find(user => user.email === 'guest@example.com');
if (!admin || !guest) throw new Error('seed failed');

const adminActor: Actor = { userId: admin.id, permissions: admin.permissions };
const guestActor: Actor = { userId: guest.id, permissions: guest.permissions };

const line = (title: string): void => console.log(`\n=== ${title} ===`);

line('Каталог');
for (const resource of system.listResources()) {
  console.log(`${resource.name} [${resource.type}] active=${resource.isActive}`);
}

const room = system.listResources().find(item => item.type === 'meeting-room');
if (!room) throw new Error('no meeting room in seed');

line('События');
system.onReservationEvent('reservation_created', event => {
  console.log(`created: ${event.reservationId} on ${event.resourceId}`);
});
system.onReservationEvent('reservation_cancelled', event => {
  console.log(`cancelled: ${event.reservationId}`);
});

line('Бронь на завтра');
const start = Date.now() + DAY;
const booking = system.createReservation(
  { resourceId: room.id, userId: guest.id, timeSlot: { start, end: start + HOUR }, purpose: 'Design review' },
  guestActor
);
if (!booking.success) throw new Error(booking.error.message);
const reservationId = booking.value[0]?.id ?? '';
console.log(`ok: ${reservationId} (${booking.value[0]?.status})`);

line('Конфликт');
const clash = system.createReservation(
  { resourceId: room.id, userId: guest.id, timeSlot: { start: start + 30 * 60 * 1000, end: start + 2 * HOUR }, purpose: 'Clash' },
  guestActor
);
console.log(clash.success ? 'unexpected success' : `rejected: ${clash.error.code} — ${clash.error.message}`);

line('Серия еженедельных встреч');
const series = system.createReservation(
  {
    resourceId: room.id,
    userId: admin.id,
    timeSlot: { start: start + 3 * DAY, end: start + 4 * DAY },
    purpose: 'Weekly sync',
    recurrenceRule: { frequency: 'weekly', interval: 1, daysOfWeek: [1], occurrences: 3 }
  },
  adminActor
);
if (series.success) {
  console.log(`created ${series.value.length} reservations, seriesId=${series.value[0]?.seriesId}`);
} else {
  console.log(`rejected: ${series.error.message}`);
}

line('Смена статуса');
const confirmed = system.changeStatus(reservationId, 'confirmed', adminActor);
console.log(confirmed.success ? `status=${confirmed.value.status}` : `rejected: ${confirmed.error.message}`);

const illegal = system.changeStatus(reservationId, 'pending', adminActor);
console.log(illegal.success ? 'unexpected success' : `rejected: ${illegal.error.code}`);

line('Отмена');
const cancelled = system.cancelReservation(reservationId, 'client rescheduled', guestActor);
console.log(cancelled.success ? `status=${cancelled.value.status}` : `rejected: ${cancelled.error.message}`);

line('Доступность');
const free = system.checkAvailability(room.id, { start, end: start + HOUR });
console.log(`available=${free.success ? free.value : 'n/a'}`);

line('Права');
const denied = system.createReservation(
  { resourceId: room.id, userId: guest.id, timeSlot: { start: start + 5 * DAY, end: start + 6 * DAY }, purpose: 'No permission' },
  { userId: guest.id, permissions: [] }
);
console.log(denied.success ? 'unexpected success' : `rejected: ${denied.error.code}`);

line('Статистика');
console.log(JSON.stringify(system.stats(), null, 2));