import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LogRecord, Outcome, Publication } from '@campusflow/event-contracts';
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
});
