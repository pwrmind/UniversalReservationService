// ================================================================
// HTTP: маршруты бронирований
// Порядок важен: специфичные пути регистрируются до '/:id'.
// ================================================================

import { resolveActor } from '../context.ts';
import { assertVisible, requireNumberParam, requireStringQuery } from '../guards.ts';
import { readJsonBody, sendJson } from '../json.ts';
import { DomainError, errorCodes } from '../../domain/errors.ts';
import type { ReservationSystem, TimeRange } from '../../application/contracts.ts';
import type { CreateReservationInput } from '../../domain/types.ts';
import { Permissions } from '../../domain/types.ts';
import type { RouteContext, Router } from '../router.ts';

const rangeOf = (context: RouteContext): TimeRange => ({
  from: requireNumberParam(context.query.get('from'), 'from'),
  to: requireNumberParam(context.query.get('to'), 'to')
});

export const registerReservationRoutes = (router: Router, system: ReservationSystem): void => {
  router.get('/reservations/availability', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const resourceId = requireStringQuery(context, 'resourceId');
    const start = requireNumberParam(context.query.get('start'), 'start');
    const end = requireNumberParam(context.query.get('end'), 'end');
    const result = system.checkAvailability(resourceId, { start, end });
    if (!result.success) throw result.error;
    sendJson(context.response, 200, { resourceId, start, end, available: result.value });
  });

  router.get('/reservations', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const resourceId = context.query.get('resourceId');
    const userId = context.query.get('userId');
    const status = context.query.get('status');
    const from = context.query.get('from');
    const to = context.query.get('to');

    // Без прав администратора пользователь видит только свои брони.
    const scoped = actor.permissions.includes(Permissions.ManageResources)
      ? system.listReservations()
      : system.listReservations(item => item.userId === actor.userId);

    const range = from === null && to === null ? null : rangeOf(context);
    const items = scoped.filter(item =>
      (resourceId === null || item.resourceId === resourceId) &&
      (userId === null || item.userId === userId) &&
      (status === null || item.status === status) &&
      (range === null || (item.timeSlot.start < range.to && item.timeSlot.end > range.from))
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
      sendJson(context.response, 404, { error: { code: 'NOT_FOUND', message: 'Reservation not found' } });
      return;
    }
    assertVisible(actor, [reservation]);
    sendJson(context.response, 200, reservation);
  });

  router.post('/reservations', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const payload = (await readJsonBody(context.request)) as CreateReservationInput;
    const result = system.createReservation(payload, actor);
    if (!result.success) throw result.error;
    sendJson(context.response, 201, { items: result.value, count: result.value.length });
  });

  router.patch('/reservations/:id', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const payload = await readJsonBody(context.request);
    const result = system.updateReservation(
      context.params['id'] ?? '',
      payload as Record<string, unknown>,
      actor
    );
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });

  router.post('/reservations/:id/status', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    const payload = (await readJsonBody(context.request)) as { status?: string };
    if (typeof payload.status !== 'string') {
      throw new DomainError(errorCodes.VALIDATION, 'status is required');
    }
    const result = system.changeStatus(
      context.params['id'] ?? '',
      payload.status as Parameters<ReservationSystem['changeStatus']>[1],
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