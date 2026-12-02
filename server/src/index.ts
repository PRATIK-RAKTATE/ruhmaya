import { NodeSDK } from '@opentelemetry/sdk-node';
import express from 'express';
import { createBrainerManagement } from './brainer/embed.js';
import { logger } from './brainer/observe.js';

const telemetry = process.env.OTEL_EXPORTER_OTLP_ENDPOINT ? new NodeSDK({ serviceName: 'brainer-management' }) : undefined;
telemetry?.start();
try {
  const management = await createBrainerManagement();
  try {
    const app = express();
    app.disable('x-powered-by');
    app.use(management.app);
    const port = Number(process.env.BRAINER_PORT ?? process.env.PORT ?? 3000);
    const host = process.env.BRAINER_HOST ?? process.env.HOST ?? '127.0.0.1';
    const server = app.listen(port, host, () => logger.info({ event: 'management_listening', host, port }));
    let closing = false;
    const shutdown = async () => {
      if (closing) return;
      closing = true;
      await new Promise<void>(resolve => {
        server.close(() => resolve());
        setTimeout(() => { server.closeAllConnections(); resolve(); }, 5000).unref();
      });
      await management.close();
      await telemetry?.shutdown();
    };
    process.once('SIGTERM', () => void shutdown());
    process.once('SIGINT', () => void shutdown());
    server.once('error', () => {
      logger.error({ event: 'management_listen_failed' });
      process.exitCode = 1;
      void shutdown();
    });
  } catch (error) {
    await management.close();
    throw error;
  }
} catch (error) {
  logger.error({ event: 'management_start_failed', reason: error instanceof Error && /^[A-Za-z0-9 _-]{1,150}$/.test(error.message) ? error.message : 'Check runtime settings and connectivity' });
  await telemetry?.shutdown();
  process.exitCode = 1;
}
