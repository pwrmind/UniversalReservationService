// ================================================================
// ТЕСТЫ HTTP-слоя: реальный сервер, реальные запросы
// ================================================================

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { startService } from '../src/index.ts';
import type { Service } from '../src/index.ts';
import { Permissions } from '../src/domain/types.ts';

const DAY = 24 * 60 * 60 * 1000;
let service: Service;
let baseUrl = '';
let adminId = '';
let guestId = '';
let resourceId = '';

const call = async (
  method: string,
  path: string,
  options: { body?: unknown; userId?: string } = {}
): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(options.userId ? { 'x-user-id': options.userId } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : JSON.parse(text) };
};

before(async () => {
  service = await startService({ port: 0, seed: true });
  baseUrl = service.url;

  const users = service.system.listUsers();
  adminId = users.find(user => user.email === 'admin@example.com')?.id ?? '';
  guestId = users.find(user => user.email === 'guest@example.com')?.id ?? '';
  resourceId = service.system.listResources()[0]?.id ?? '';
});

after(async () => {
  await service.close();
});

test('GET /health: отдаёт счётчики без аутентификации', async () => {
  const { status, body } = await call('GET', '/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.reservations, 'number');
});

test('GET /nope: 404 с доменным форматом ошибки', async () => {
  const { status, body } = await call('GET', '/nope');
  assert.equal(status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
});

test('PUT /health: 405 со списком допустимых методов', async () => {
  const { status, body } = await call('PUT', '/health', { body: {} });
  assert.equal(status, 405);
  assert.equal(body.error.code, 'METHOD_NOT_ALLOWED');
});

test('защита: без x-user-id — 401, с неизвестным — 401', async () => {
  assert.equal((await call('GET', '/reservations')).status, 401);
  assert.equal((await call('GET', '/reservations', { userId: 'ghost' })).status, 401);
});

test('ресурсы: создание требует manage_resources', async () => {
  const forbidden = await call('POST', '/resources', { userId: guestId, body: { name: 'X', type: 'spotlight', isActive: true, metadata: {} } });
  assert.equal(forbidden.status, 403);

  const invalid = await call('POST', '/resources', { userId: adminId, body: { name: '', type: 'spotlight', isActive: true, metadata: {} } });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');

  const created = await call('POST', '/resources', { userId: adminId, body: { name: 'Room 99', type: 'meeting-room', isActive: true, metadata: { floor: 9 } } });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'Room 99');

  const list = await call('GET', '/resources?type=meeting-room');
  assert.equal(list.status, 200);
  assert.ok(list.body.items.length >= 2);
});

test('PATCH /resources/:id: id и createdAt нельзя подменить', async () => {
  const patched = await call('PATCH', `/resources/${resourceId}`, {
    userId: adminId,
    body: { id: 'hacked', createdAt: 1, name: 'Room 42 renamed' }
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.id, resourceId);
  assert.notEqual(patched.body.createdAt, 1);
  assert.equal(patched.body.name, 'Room 42 renamed');
});

test('DELETE /resources/:id: деактивирует ресурс', async () => {
  const created = await call('POST', '/resources', { userId: adminId, body: { name: 'Temp', type: 'workspace', isActive: true, metadata: {} } });
  const id = created.body.id as string;

  const deleted = await call('DELETE', `/resources/${id}`, { userId: adminId });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.isActive, false);
});

test('бронирование: полный цикл через HTTP', async () => {
  const start = Date.now() + 2 * DAY;
  const created = await call('POST', '/reservations', {
    userId: guestId,
    body: { resourceId, userId: guestId, timeSlot: { start, end: start + 60 * 60 * 1000 }, purpose: 'Interview' }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.count, 1);
  const id = created.body.items[0].id as string;

  const conflict = await call('POST', '/reservations', {
    userId: guestId,
    body: { resourceId, userId: guestId, timeSlot: { start: start + 60 * 1000, end: start + 90 * 60 * 1000 }, purpose: 'Clash' }
  });
  assert.equal(conflict.status, 409);

  const availability = await call('GET', `/reservations/availability?resourceId=${resourceId}&start=${start}&end=${start + 60 * 1000}`, { userId: guestId });
  assert.equal(availability.status, 200);
  assert.equal(availability.body.available, false);

  const confirmed = await call('POST', `/reservations/${id}/status`, { userId: adminId, body: { status: 'confirmed' } });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.status, 'confirmed');

  const illegal = await call('POST', `/reservations/${id}/status`, { userId: adminId, body: { status: 'pending' } });
  assert.equal(illegal.status, 409);

  const cancelled = await call('DELETE', `/reservations/${id}?reason=changed+plans`, { userId: guestId });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');

  const freed = await call('GET', `/reservations/availability?resourceId=${resourceId}&start=${start}&end=${start + 60 * 1000}`, { userId: guestId });
  assert.equal(freed.body.available, true);
});

test('бронирование: гость не видит чужие брони, админ видит все', async () => {
  const start = Date.now() + 5 * DAY;
  const created = await call('POST', '/reservations', {
    userId: guestId,
    body: { resourceId, userId: guestId, timeSlot: { start, end: start + 60 * 60 * 1000 }, purpose: 'Private' }
  });
  const id = created.body.items[0].id as string;

  const asGuest = await call('GET', `/reservations/${id}`, { userId: guestId });
  assert.equal(asGuest.status, 200);

  const asAdmin = await call('GET', `/reservations/${id}`, { userId: adminId });
  assert.equal(asAdmin.status, 200);

  const intruder = service.system.createUser({ email: 'intruder@example.com', name: 'Intruder', permissions: [] });
  const intruderId = intruder.success ? intruder.value.id : '';
  const list = await call('GET', '/reservations', { userId: intruderId });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.some((item: { id: string }) => item.id === id), false);

  const scoped = await call('GET', `/reservations?resourceId=${resourceId}`, { userId: adminId });
  assert.ok(scoped.body.items.length >= 1);
});

test('серия повторений: GET /reservations/series/:seriesId', async () => {
  const start = Date.now() + 7 * DAY;
  const created = await call('POST', '/reservations', {
    userId: adminId,
    body: {
      resourceId,
      userId: adminId,
      timeSlot: { start, end: start + 60 * 60 * 1000 },
      purpose: 'Weekly',
      recurrenceRule: { frequency: 'weekly', interval: 1, daysOfWeek: [2], occurrences: 3 }
    }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.count, 3);
  const seriesId = created.body.items[0].seriesId as string;
  assert.ok(seriesId);

  const series = await call('GET', `/reservations/series/${seriesId}`, { userId: adminId });
  assert.equal(series.status, 200);
  assert.equal(series.body.count, 3);
});

test('тело запроса: невалидный JSON — 400, слишком большое — 413', async () => {
  const badJson = await fetch(`${baseUrl}/resources`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': adminId },
    body: '{not json'
  });
  assert.equal(badJson.status, 400);

  const huge = await fetch(`${baseUrl}/resources`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': adminId },
    body: JSON.stringify({ name: 'x'.repeat(70 * 1024), type: 'workspace', isActive: true, metadata: {} })
  });
  assert.equal(huge.status, 413);
});

test('тело запроса: не объект — 400', async () => {
  const asArray = await fetch(`${baseUrl}/resources`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': adminId },
    body: '[1,2,3]'
  });
  assert.equal(asArray.status, 400);

  const asScalar = await fetch(`${baseUrl}/reservations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': guestId },
    body: '"nope"'
  });
  assert.equal(asScalar.status, 400);
});

test('GET /reservations: фильтр по диапазону и проверка его параметров', async () => {
  const start = Date.now() + 11 * DAY;
  const created = await call('POST', '/reservations', {
    userId: guestId,
    body: { resourceId, userId: guestId, timeSlot: { start, end: start + 60 * 60 * 1000 }, purpose: 'Range' }
  });
  assert.equal(created.status, 201);

  const inRange = await call('GET', `/reservations?from=${start - 1000}&to=${start + 2000}`, { userId: guestId });
  assert.equal(inRange.status, 200);
  assert.ok(inRange.body.items.some((item: { id: string }) => item.id === created.body.items[0].id));

  const outOfRange = await call('GET', `/reservations?from=${start + 10 * DAY}&to=${start + 11 * DAY}`, { userId: guestId });
  assert.equal(outOfRange.status, 200);
  assert.equal(outOfRange.body.items.some((item: { id: string }) => item.id === created.body.items[0].id), false);

  const partial = await call('GET', `/reservations?from=${start}`, { userId: guestId });
  assert.equal(partial.status, 400);

  const notANumber = await call('GET', `/reservations?from=abc&to=${start}`, { userId: guestId });
  assert.equal(notANumber.status, 400);
});

test('GET /users/:id и /resources/:id: 404 в едином формате ошибки', async () => {
  const user = await call('GET', '/users/missing', { userId: adminId });
  assert.equal(user.status, 404);
  assert.equal(user.body.error.code, 'NOT_FOUND');
  assert.equal(user.body.error.message, 'User not found');

  const resource = await call('GET', '/resources/missing', { userId: adminId });
  assert.equal(resource.status, 404);
  assert.equal(resource.body.error.message, 'Resource not found');
});

test('GET /events: SSE-поток доставляет доменные события', async () => {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}/events?resourceId=${resourceId}`, {
    headers: { 'x-user-id': adminId },
    signal: controller.signal
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);

  const start = Date.now() + 9 * DAY;
  const created = await call('POST', '/reservations', {
    userId: adminId,
    body: { resourceId, userId: adminId, timeSlot: { start, end: start + 60 * 60 * 1000 }, purpose: 'SSE probe' }
  });
  assert.equal(created.status, 201);

  const reader = response.body?.getReader();
  assert.ok(reader);
  const decoder = new TextDecoder();
  let buffer = '';
  const deadline = Date.now() + 3000;

  while (!buffer.includes('reservation_created') && Date.now() < deadline) {
    const chunk: { done?: boolean; value?: Uint8Array } = await Promise.race([
      reader.read(),
      new Promise<{ done: true }>(resolve => setTimeout(() => resolve({ done: true }), 200))
    ]);
    if (chunk.done || chunk.value === undefined) break;
    buffer += decoder.decode(chunk.value, { stream: true });
  }

  controller.abort();
  assert.match(buffer, /event: reservation_created/);
  assert.match(buffer, new RegExp(created.body.items[0].id));
});

test('GET /events: без view_reservations — 403', async () => {
  const intruder = service.system.createUser({ email: 'nosse@example.com', name: 'No SSE', permissions: [] });
  const { status } = await call('GET', '/events', { userId: intruder.success ? intruder.value.id : '' });
  assert.equal(status, 403);
});

test('первый пользователь создаётся без аутентификации (bootstrap)', async () => {
  const fresh = await startService({ port: 0, seed: false });
  try {
    const response = await fetch(`${fresh.url}/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'root@example.com', name: 'Root', permissions: Object.values(Permissions) })
    });
    assert.equal(response.status, 201);
    const body = (await response.json()) as { email: string };
    assert.equal(body.email, 'root@example.com');
  } finally {
    await fresh.close();
  }
});