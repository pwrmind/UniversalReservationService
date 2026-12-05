// ================================================================
// HTTP: поток событий бронирований (Server-Sent Events)
// ================================================================

import { resolveActor } from '../context.ts';
import { sendJson } from '../json.ts';
import { Permissions } from '../../domain/types.ts';
import type { ReservationEvent, ReservationEventType } from '../../domain/types.ts';
import { RESERVATION_EVENT_TYPES } from '../../domain/types.ts';
import type { ReservationSystem } from '../../application/contracts.ts';
import type { RouteContext, Router } from '../router.ts';

const HEARTBEAT_MS = 15_000;

export const registerEventRoutes = (router: Router, system: ReservationSystem): void => {
  router.get('/events', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    if (!actor.permissions.includes(Permissions.ViewReservations)) {
      sendJson(context.response, 403, { error: { code: 'FORBIDDEN', message: 'Missing permission: view_reservations' } });
      return;
    }

    const filter = context.query.get('resourceId');
    const response = context.response;
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
      'x-accel-buffering': 'no'
    });
    response.write(': connected\n\n');

    const send = (event: ReservationEvent): void => {
      if (filter !== null && event.resourceId !== filter) return;
      response.write(`event: ${event.type}\n`);
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    const unsubscribes = RESERVATION_EVENT_TYPES.map((type: ReservationEventType) =>
      system.onReservationEvent(type, send)
    );
    const heartbeat = setInterval(() => response.write(': ping\n\n'), HEARTBEAT_MS);

    const cleanup = (): void => {
      clearInterval(heartbeat);
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
    response.on('close', cleanup);
  });
};