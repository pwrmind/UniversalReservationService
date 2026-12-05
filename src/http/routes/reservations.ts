// ================================================================
// HTTP: маршруты бронирований
// Порядок важен: специфичные пути регистрируются до '/:id'.
// ================================================================

import { resolveActor } from '../context.ts';
import { assertVisible, requireNumberQuery, requireStringQuery } from '../guards.ts';
import { readJsonObject, sendJson } from '../json.ts';
import { DomainError, errorCodes } from '../../domain/errors.ts';
import { overlapsRange } from '../../domain/validation.ts';
import type { ReservationSystem, TimeRange } from '../../application/contracts.ts';
import type { CreateReservationInput } from '../../domain/types.ts';
import { Permissions } from '../../domain/types.ts';
import type { RouteContext, Router } from '../router.ts';

const rangeOf = (context: RouteContext): TimeRange => ({
  from: requireNumberQuery(context.query, 'from'),
  to: requireNumberQuery(context.query, 'to')
});

export const registerReservationRoutes = (router: Router, system: ReservationSystem): void => {
  router.get('/reservations/availability', (context: RouteContext) => {
    resolveActor(system, context.request);
    const resourceId = requireStringQuery(context.query, 'resourceId');
    const start = requireNumberQuery(context.query, 'start');
    const end = requireNumberQuery(context.query, 'end');
    const result = system.checkAvailability(resourceId, { start, end });
    if (!result.success) throw result.error;
    sendJson(context.response, 200, { resourceId, start, end, available: result.value });
  });

  router.get('/reservations', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const resourceId = context.query.get('resourceId');
    const userId = context.query.get('userId');
    const status = context.query.get('status');
    const hasRange = context.query.has('from') || context.query.has('to');

    // Без прав администратора пользователь видит только свои брони.
    const scoped = actor.permissions.includes(Permissions.ManageResources)
      ? system.listReservations()
      : system.listReservations(item => item.userId === actor.userId);

    const range = hasRange ? rangeOf(context) : null;
    const items = scoped.filter(item =>
      (resourceId === null || item.resourceId === resourceId) &&
      (userId === null || item.userId === userId) &&
      (status === null || item.status === status) &&
      (range === null || overlapsRange(item.timeSlot, range))
    );
    sendJson(context.response, 200, { items, count: items.length });
  });

  router.get('/reservations/series/:seriesId', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const seriesId = context.params['seriesId'] ?? '';
    const items = system.listReservations(item => item.seriesId === seriesId);
    assertVisible(actor, items);
    sendJson(context.response, 200, { seriesId, items, count: items.length });
  });

  router.get('/reservations/:id', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const reservation = system.getReservation(context.params['id'] ?? '');
    if (reservation === null) {
      throw new DomainError(errorCodes.NOT_FOUND, 'Reservation not found');
    }
    assertVisible(actor, [reservation]);
    sendJson(context.response, 200, reservation);
  });

  router.post('/reservations', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const payload = (await readJsonObject(context.request)) as CreateReservationInput;
    const result = system.createReservation(payload, actor);
    if (!result.success) throw result.error;
    sendJson(context.response, 201, { items: result.value, count: result.value.length });
  });

  router.patch('/reservations/:id', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const payload = await readJsonObject(context.request);
    const result = system.updateReservation(context.params['id'] ?? '', payload, actor);
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });

  router.post('/reservations/:id/status', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const payload = await readJsonObject(context.request);
    if (typeof payload['status'] !== 'string') {
      throw new DomainError(errorCodes.VALIDATION, 'status is required');
    }
    const result = system.changeStatus(
      context.params['id'] ?? '',
      payload['status'] as Parameters<ReservationSystem['changeStatus']>[1],
      actor
    );
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });

  router.delete('/reservations/:id', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const reason = context.query.get('reason') ?? 'cancelled via API';
    const result = system.cancelReservation(context.params['id'] ?? '', reason, actor);
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });
};