import { errorMessage, type DiagnosticLog } from '@campusflow/rabbitmq-client';

/** Run cleanup once on SIGTERM/SIGINT, with a hard cap below Docker's 10 s kill. */
export function onShutdown(log: DiagnosticLog, cleanup: () => Promise<void>): void {
  let started = false;
  const handler = (signal: string): void => {
    if (started) return;
    started = true;
    log.info('shutting down', { signal });
    setTimeout(() => process.exit(1), 8_000).unref();
    cleanup().then(
      () => process.exit(0),
      (error: unknown) => {
        log.error('shutdown failed', { error: errorMessage(error) });
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', handler);
  process.on('SIGINT', handler);
}
