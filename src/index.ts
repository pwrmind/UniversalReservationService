// ================================================================
// КОРОТЕВА (composition root): связывает домен, приложение и HTTP
// ================================================================

import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import type { Server } from 'node:http';
import { loadConfig } from './config.ts';
import { createReservationSystem } from './application/reservationSystem.ts';
import { seedDemoData } from './application/seed.ts';
import type { ReservationSystem } from './application/contracts.ts';
import { createRequestHandler } from './http/server.ts';

export interface Service {
  system: ReservationSystem;
  server: Server;
  url: string;
  close: () => Promise<void>;
}

export const startService = async (options: { port?: number; host?: string; seed?: boolean } = {}): Promise<Service> => {
  const config = loadConfig();
  const port = options.port ?? config.port;
  const host = options.host ?? config.host;
  const seed = options.seed ?? config.seedDemoData;

  const system = createReservationSystem();
  if (seed) seedDemoData(system);

  const server = createServer(createRequestHandler(system));
  await new Promise<void>(resolve => server.listen(port, host, resolve));

  const address = server.address();
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;

  return {
    system,
    server,
    url: `http://${host}:${actualPort}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close(error => (error ? reject(error) : resolve()));
      })
  };
};

const isEntryPoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
  const service = await startService();
  const config = loadConfig();
  console.log(`Reservation service listening on ${service.url} (seed=${config.seedDemoData})`);

  const shutdown = (): void => {
    void service.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}