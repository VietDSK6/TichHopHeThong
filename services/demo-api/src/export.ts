import type { MonitoringStore, Run } from './store.ts';

const cell = (value: string | number | null): string => {
  const text = value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** One row per (event, expected destination). A missing outcome is an empty cell, never a zero. */
export function outcomesCsv(run: Run, store: MonitoringStore): string {
  const header = [
    ...['run_id', 'lab', 'event_id', 'publish_state', 'publish_attempts', 'occurred_at'],
    ...['confirmed_or_settled_at', 'destination', 'outcome', 'worker_id', 'effect_id'],
    ...['committed_at', 'latency_ms', 'publish_error'],
  ];
  const lines = [header.join(',')];
  for (const event of store.exportEvents(run.runId)) {
    for (const destination of run.destinations) {
      const outcome = event.outcomes.find((o) => o.destination === destination);
      const latency = outcome
        ? Date.parse(outcome.committedAt) - Date.parse(event.occurredAt)
        : null;
      lines.push(
        [
          run.runId,
          run.lab,
          event.eventId,
          event.publishState,
          event.publishAttempts,
          event.occurredAt,
          event.settledAt,
          destination,
          outcome ? 'committed' : 'not_observed',
          outcome?.workerId ?? null,
          outcome?.effectId ?? null,
          outcome?.committedAt ?? null,
          latency,
          event.error,
        ]
          .map(cell)
          .join(','),
      );
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}
