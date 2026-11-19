import { env } from './config/env.js';
import { log } from './lib/logger.js';

// Validate configuration before anything else; exit with a clear message if it's wrong.
let config;
try {
  config = env();
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const { createApp } = await import('./app.js');
const { startReconciler } = await import('./services/reconcile.js');
const app = createApp();
const stopReconciler = startReconciler();

const server = app.listen(config.PORT, () => {
  log.info('server.started', { port: config.PORT, env: config.NODE_ENV, payments: config.PAYMENT_PROVIDER });
  if (config.PAYMENT_PROVIDER === 'mock') {
    log.warn('payments.mock_mode', { note: 'Development mock checkout is active. No real payments are possible.' });
  }
});

function shutdown(signal: string) {
  log.info('server.stopping', { signal });
  stopReconciler?.();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
