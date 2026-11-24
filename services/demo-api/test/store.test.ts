import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LogRecord, Outcome, Publication } from '@campusflow/event-contracts';
import { outcomesCsv } from '../src/export.ts';
import { MonitoringStore, type Run } from '../src/store.ts';

const newRun = (lab: 'mq' | 'pubsub' = 'mq'): Run => ({
  runId: randomUUID(),
  lab,
  state: 'created',
  reason: null,
  config: { count: 1, delayMs: 0 },
  destinations: ['finance'],
  jobRunning: false,
  createdAt: new Date().toISOString(),
  startedAt: null,
  finishedAt: null,
});

const publication = (runId: string): Publication => ({
  changeSeq: 1,
  state: 'confirmed',
  attempts: 1,
  settledAt: new Date().toISOString(),
  error: null,
  event: {
    eventId: randomUUID(),
    eventType: 'student.enrolled',
    eventVersion: 1,
    runId,
    lab: 'mq',
    source: 'academic-service',
    occurredAt: new Date().toISOString(),
    payload: {
      enrollmentId: randomUUID(),
      studentId: 'DEMO-STU-0001',
      courseId: 'DEMO-C01',
      semester: '2026-2027-1',
      credits: 3,
    },
  },
});

const outcome = (runId: string, eventId: string): Outcome => ({
  runId,
  eventId,
  effectId: randomUUID(),
  workerId: 'finance-worker-1',
  attemptId: randomUUID(),
  committedAt: new Date().toISOString(),
});

const log = (runId: string, eventId: string, stage: LogRecord['stage']): LogRecord => ({
  logId: randomUUID(),
  runId,
  eventId,
  service: 'finance-mq',
  workerId: 'finance-worker-1',
  attemptId: randomUUID(),
  stage,
  at: new Date().toISOString(),
  details: {},
});

describe('MonitoringStore', () => {
  it('allows one active run per lab, and labs do not block each other', () => {
    const store = new MonitoringStore(':memory:');
    const [a, b, other] = [newRun(), newRun(), newRun('pubsub')];
    for (const run of [a, b, other]) store.createRun(run, null);
    expect(store.startRun(a.runId, ['finance'], a.config)).toBe(true);
    expect(store.startRun(b.runId, ['finance'], b.config)).toBe(false);
    expect(store.startRun(other.runId, ['finance'], other.config)).toBe(true);
    store.updateActive(a.runId, 'completed', false);
    expect(store.startRun(b.runId, ['finance'], b.config)).toBe(true);
  });

  it('does not resurrect a cancelled run', () => {
    const store = new MonitoringStore(':memory:');
    const run = newRun();
    store.createRun(run, null);
    store.startRun(run.runId, ['finance'], run.config);
    store.cancelRun(run.runId, 'test');
    store.updateActive(run.runId, 'completed', false);
    expect(store.run(run.runId)?.state).toBe('cancelled');
  });

  it('ingests a resent log batch only once', () => {
    const store = new MonitoringStore(':memory:');
    const records = [log(randomUUID(), randomUUID(), 'RECEIVED')];
    expect(store.ingestLogs(records)).toBe(1);
    expect(store.ingestLogs(records)).toBe(0);
  });

  it('counts an outcome once per event and destination, apart from delivery attempts', () => {
    const store = new MonitoringStore(':memory:');
    const run = newRun();
    const p = publication(run.runId);
    const { eventId } = p.event;
    store.upsertPublications([p]);
    expect(store.missingOutcomes(run.runId, 'finance', ['finance-mq'])).toEqual({
      missing: 1,
      rejected: 0,
    });
    store.ingestLogs([log(run.runId, eventId, 'RECEIVED'), log(run.runId, eventId, 'RECEIVED')]);
    store.upsertOutcomes('finance', [outcome(run.runId, eventId)]);
    store.upsertOutcomes('finance', [outcome(run.runId, eventId)]);
    expect(store.outcomeCounts(run.runId)).toEqual([
      { destination: 'finance', workerId: 'finance-worker-1', count: 1 },
    ]);
    expect(store.stageCounts(run.runId).RECEIVED).toBe(2);
    expect(store.missingOutcomes(run.runId, 'finance', ['finance-mq']).missing).toBe(0);
  });

  it('recognises a rejected delivery as an outcome that will not come', () => {
    const store = new MonitoringStore(':memory:');
    const run = newRun();
    const p = publication(run.runId);
    store.upsertPublications([p]);
    store.ingestLogs([log(run.runId, p.event.eventId, 'REJECTED')]);
    expect(store.missingOutcomes(run.runId, 'finance', ['finance-mq'])).toEqual({
      missing: 1,
      rejected: 1,
    });
  });

  it('reopens only a retryable run, and not while another run of the lab is active', () => {
    const store = new MonitoringStore(':memory:');
    const [a, b] = [newRun(), newRun()];
    store.createRun(a, null);
    store.createRun(b, null);
    expect(store.reopenRun(a.runId)).toBe(false);
    store.startRun(a.runId, ['finance'], a.config);
    store.updateActive(a.runId, 'partial_failed', false);
    store.startRun(b.runId, ['finance'], b.config);
    expect(store.reopenRun(a.runId)).toBe(false);
    store.updateActive(b.runId, 'completed', false);
    expect(store.reopenRun(a.runId)).toBe(true);
    expect(store.run(a.runId)).toMatchObject({ state: 'publishing', finishedAt: null });
    expect(store.reopenRun(b.runId)).toBe(false);
  });

  it('counts dropped log records only from the start of a run', () => {
    const store = new MonitoringStore(':memory:');
    store.recordDroppedLogs('finance-mq', 3);
    expect(store.droppedLogsSince('2000-01-01T00:00:00.000Z')).toBe(3);
    expect(store.droppedLogsSince('2999-01-01T00:00:00.000Z')).toBe(0);
  });

  it('exports a missing outcome as not observed instead of inventing one', () => {
    const store = new MonitoringStore(':memory:');
    const run = { ...newRun(), destinations: ['finance', 'analytics'] };
    const p = publication(run.runId);
    store.upsertPublications([{ ...p, error: 'a "quoted", reason' }]);
    store.upsertOutcomes('finance', [outcome(run.runId, p.event.eventId)]);
    const [, finance, analytics] = outcomesCsv(run, store).split('\r\n');
    expect(finance).toContain(',finance,committed,finance-worker-1,');
    expect(analytics).toContain(',analytics,not_observed,,,,,');
    expect(finance).toContain('"a ""quoted"", reason"');
  });

  it('searches events by ID, publish state and outcome completeness', () => {
    const store = new MonitoringStore(':memory:');
    const run = newRun();
    const done = publication(run.runId);
    const open = { ...publication(run.runId), changeSeq: 2, state: 'unknown' as const };
    store.upsertPublications([done, open]);
    store.upsertOutcomes('finance', [outcome(run.runId, done.event.eventId)]);
    const find = (change: object) =>
      store
        .searchEvents(
          run.runId,
          { search: '', state: null, outcome: null, expected: 1, ...change },
          0,
          10,
        )
        .items.map((item) => item['eventId']);
    expect(find({})).toHaveLength(2);
    expect(find({ state: 'unknown' })).toEqual([open.event.eventId]);
    expect(find({ outcome: 'missing' })).toEqual([open.event.eventId]);
    expect(find({ outcome: 'complete' })).toEqual([done.event.eventId]);
    expect(find({ search: done.event.eventId.slice(0, 13).toUpperCase() })).toEqual([
      done.event.eventId,
    ]);
    expect(find({ search: '%' })).toEqual([]);
  });
});
