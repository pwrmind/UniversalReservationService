// ================================================================
// HTTP: маршруты ресурсов и пользователей
// ================================================================

import { optionalActor, resolveActor } from '../context.ts';
import { requirePermission } from '../guards.ts';
import { readJsonObject, sendJson } from '../json.ts';
import { DomainError, errorCodes } from '../../domain/errors.ts';
import type { ReservationSystem } from '../../application/contracts.ts';
import { Permissions } from '../../domain/types.ts';
import type { RouteContext, Router } from '../router.ts';

const notFound = (entity: string): DomainError =>
  new DomainError(errorCodes.NOT_FOUND, `${entity} not found`);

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
    if (resource === null) throw notFound('Resource');
    sendJson(context.response, 200, resource);
  });

  router.post('/resources', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    requirePermission(actor, Permissions.ManageResources);
    const payload = await readJsonObject(context.request);
    const result = system.createResource(payload as Parameters<ReservationSystem['createResource']>[0]);
    if (!result.success) throw result.error;
    sendJson(context.response, 201, result.value);
  });

  router.patch('/resources/:id', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    requirePermission(actor, Permissions.ManageResources);
    const payload = await readJsonObject(context.request);
    const result = system.updateResource(context.params['id'] ?? '', payload);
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
    if (user === null) throw notFound('User');
    sendJson(context.response, 200, user);
  });

  router.post('/users', async (context: RouteContext) => {
    const actor = optionalActor(system, context.request);
    // Первый пользователь создаётся без прав (bootstrap), остальные — только админом.
    if (system.listUsers().length > 0) requirePermission(actor, Permissions.ManageUsers);
    const payload = await readJsonObject(context.request);
    const result = system.createUser(payload as Parameters<ReservationSystem['createUser']>[0]);
    if (!result.success) throw result.error;
    sendJson(context.response, 201, result.value);
  });

  router.patch('/users/:id', async (context: RouteContext) => {
    const actor = resolveActor(system, context.request);
    if (actor.userId !== context.params['id']) requirePermission(actor, Permissions.ManageUsers);
    const payload = await readJsonObject(context.request);
    const result = system.updateUser(context.params['id'] ?? '', payload);
    if (!result.success) throw result.error;
    sendJson(context.response, 200, result.value);
  });
};