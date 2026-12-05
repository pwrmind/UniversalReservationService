// ================================================================
// HTTP: минимальный маршрутизатор с параметрами пути
// ================================================================

import type { IncomingMessage, ServerResponse } from 'node:http';

export interface RouteContext {
  request: IncomingMessage;
  response: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  path: string;
  method: string;
}

export type RouteHandler = (context: RouteContext) => void | Promise<void>;

interface Route {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export type MatchResult =
  | { kind: 'ok'; handler: RouteHandler; params: Record<string, string> }
  | { kind: 'not_found' }
  | { kind: 'method_not_allowed'; allowed: string[] };

export class Router {
  #routes: Route[] = [];

  add(method: string, pattern: string, handler: RouteHandler): this {
    this.#routes.push({ method, segments: pattern.split('/').filter(Boolean), handler });
    return this;
  }

  get = (pattern: string, handler: RouteHandler): this => this.add('GET', pattern, handler);
  post = (pattern: string, handler: RouteHandler): this => this.add('POST', pattern, handler);
  patch = (pattern: string, handler: RouteHandler): this => this.add('PATCH', pattern, handler);
  delete = (pattern: string, handler: RouteHandler): this => this.add('DELETE', pattern, handler);

  match(method: string, path: string): MatchResult {
    const parts = path.split('/').filter(Boolean);
    let pathExists = false;

    for (const route of this.#routes) {
      if (route.segments.length !== parts.length) continue;
      const params: Record<string, string> = {};
      const matched = route.segments.every((segment, index) => {
        const part = parts[index] as string;
        if (segment.startsWith(':')) {
          params[segment.slice(1)] = decodeURIComponent(part);
          return true;
        }
        return segment === part;
      });
      if (!matched) continue;

      pathExists = true;
      if (route.method === method) return { kind: 'ok', handler: route.handler, params };
    }

    if (!pathExists) return { kind: 'not_found' };
    return {
      kind: 'method_not_allowed',
      allowed: [...new Set(this.#routes.filter(route => route.segments.length === parts.length).map(route => route.method))]
    };
  }
}