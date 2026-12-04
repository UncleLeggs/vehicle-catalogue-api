/** Process entry point: build the app, listen, shut down cleanly. */

import { buildApp } from './app.ts';
import { config } from './config.ts';
import { closeDb } from './db.ts';

const app = await buildApp();

try {
  await app.listen({ port: config.port, host: config.host });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Graceful shutdown: stop accepting connections, then drain the pg pool, so
// in-flight requests finish and no connection is leaked.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.log.info(`${signal} received, shutting down`);
    app.close().then(closeDb).then(() => process.exit(0)).catch(() => process.exit(1));
  });
}
