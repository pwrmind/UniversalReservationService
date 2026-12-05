// ================================================================
// HTTP: сборка маршрутов и обработчик запроса
// ================================================================

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ReservationSystem } from '../application/contracts.ts';
import { toHttpError } from './errorMapper.ts';
import { RequestBodyError, sendError, sendJson } from './json.ts';
import { Router } from './router.ts';
import { registerCatalogRoutes } from './routes/catalog.ts';
import { registerReservationRoutes } from './routes/reservations.ts';
import { registerEventRoutes } from './routes/events.ts';

export const createRouter = (system: ReservationSystem): Router => {
  const router = new Router();

  router.get('/health', (context) => {
    sendJson(context.response, 200, { status: 'ok', ...system.stats() });
  });

  registerCatalogRoutes(router, system);
  registerReservationRoutes(router, system);
  registerEventRoutes(router, system);

  return router;
};

export const createRequestHandler = (
  system: ReservationSystem,
  router: Router = createRouter(system)
) => {
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const method = request.method ?? 'GET';

    response.setHeader('access-control-allow-origin', '*');
    response.setHeader('access-control-allow-headers', 'content-type, x-user-id');
    response.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');

    if (method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    const match = router.match(method, url.pathname);
    if (match.kind === 'not_found') {
      sendError(response, 404, 'NOT_FOUND', `No route for ${method} ${url.pathname}`);
      return;
    }
    if (match.kind === 'method_not_allowed') {
      sendError(response, 405, 'METHOD_NOT_ALLOWED', `Allowed methods: ${match.allowed.join(', ')}`);
      return;
    }

    try {
      await match.handler({
        request,
        response,
        params: match.params,
        query: url.searchParams,
        path: url.pathname,
        method
      });
    } catch (error) {
      if (response.headersSent) {
        response.end();
        return;
      }
      if (error instanceof RequestBodyError) {
        sendError(response, error.status, error.code, error.message);
        return;
      }
      const mapped = toHttpError(error);
      sendError(response, mapped.status, mapped.code, mapped.message);
    }
  };
};