// ================================================================
// HTTP: маршруты ресурсов и пользователей
// ================================================================

import { optionalActor, resolveActor } from '../context.ts';
import { requirePermission } from '../guards.ts';
import { readJsonBody, sendJson } from '../json.ts';
import type { ReservationSystem } from '../../application/contracts.ts';
import { Permissions } from '../../domain/types.ts';
import type { RouteContext, Router } from '../router.ts';

export const registerCatalogRoutes = (router: Router, system: ReservationSystem): void => {
  // --- Ресурсы ---

  router.get('/resources', (context: RouteContext) => {
    const type = context.query.get('type');
    const active = context.query.get('active');
    const resources = system.listResources(item =>
      (type === null || item.type === type) &&
      (active === null || item.isActive === (active === 'true'))
    );
    sendJson(context.response, 200, { items: resources, count: resources.length });
  });

  router.get('/resources/:id', (context: RouteContext) => {
    const resource = system.getResource(context.params['id'] ?? '');
    sendJson(context.response, resource === null ? 404 : 200, resource ?? { error: { code: 'NOT_FOUND', message: 'Resource not found' } });
  });

  router.post('/resources', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    requirePermission(actor, Permissions.ManageResources);
    const payload = await readJsonBody(context.request);
    const result = system.createResource(payload as Parameters<ReservationSystem['createResource']>[0]);
    if (!result.success) throw result.error;
    sendJson(context.response, 201, result.value);
  });

  router.patch('/resources/:id', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    requirePermission(actor, Permissions.ManageResources);
    const payload = await readJsonBody(context.request);
    const result = system.updateResource(context.params['id'] ?? '', payload as Record<string, unknown>);
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });

  router.delete('/resources/:id', (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    requirePermission(actor, Permissions.ManageResources);
    const result = system.deactivateResource(context.params['id'] ?? '');
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });

  // --- Пользователи ---

  router.get('/users', (context: RouteContext) => {
    const users = system.listUsers();
    sendJson(context.response, 200, { items: users, count: users.length });
  });

  router.get('/users/:id', (context: RouteContext) => {
    const user = system.getUser(context.params['id'] ?? '');
    if (user === null) {
      sendJson(context.response, 404, { error: { code: 'NOT_FOUND', message: 'User not found' } });
      return;
    }
    sendJson(context.response, 200, user);
  });

  router.post('/users', async (context: RouteContext) => {
    const actor = optionalActor(system, context.request);
    // Первый пользователь создаётся без прав (bootstrap), остальные — только админом.
    if (system.listUsers().length > 0) requirePermission(actor, Permissions.ManageUsers);
    const payload = await readJsonBody(context.request);
    const result = system.createUser(payload as Parameters<ReservationSystem['createUser']>[0]);
    if (!result.success) throw result.error;
    sendJson(context.response, 201, result.value);
  });

  router.patch('/users/:id', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    if (actor.userId !== context.params['id']) requirePermission(actor, Permissions.ManageUsers);
    const payload = await readJsonBody(context.request);
    const result = system.updateUser(context.params['id'] ?? '', payload as Record<string, unknown>);
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });
};