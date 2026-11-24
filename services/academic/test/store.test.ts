import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pairAt } from '../src/fixtures.ts';
import { AcademicStore } from '../src/store.ts';

const request = (count: number) => ({
  runId: randomUUID(),
  lab: 'mq' as const,
  count,
  delayMs: 0,
});

describe('fixtures', () => {
  it('provides 3000 distinct student/course pairs', () => {
    const pairs = Array.from({ length: 3000 }, (_, i) => Object.values(pairAt(i)).join('|'));
    expect(new Set(pairs).size).toBe(3000);
    expect(() => pairAt(3000)).toThrow(RangeError);
  });
});

describe('AcademicStore', () => {
  it('creates 1000 enrollments with unique event and enrollment IDs', () => {
    const store = new AcademicStore(':memory:');
    const { created, events } = store.createJob(request(1000));
    expect(created).toBe(true);
    expect(new Set(events.map((e) => e.eventId)).size).toBe(1000);
    expect(new Set(events.map((e) => e.payload.enrollmentId)).size).toBe(1000);
  });

  it('does nothing when the same run is submitted again', () => {
    const store = new AcademicStore(':memory:');
    const job = request(5);
    store.createJob(job);
    expect(store.createJob(job)).toEqual({ created: false, events: [] });
    expect(store.job(job.runId)).toMatchObject({ requested: 5, pending: 5 });
  });

  it('rolls back the whole job for an unknown student', () => {
    const store = new AcademicStore(':memory:');
    const job = { ...request(1), selection: { studentId: 'NOPE', courseId: 'DEMO-C01' } };
    expect(() => store.createJob(job)).toThrow(/Unknown student/);
    expect(store.job(job.runId)).toBeNull();
  });

  it('reports every state change through the change cursor', () => {
    const store = new AcademicStore(':memory:');
    const job = request(3);
    const { events } = store.createJob(job);
    const first = store.publications(job.runId, 0, 100);
    expect(first.map((p) => p.state)).toEqual(['pending', 'pending', 'pending']);
    const cursor = first.at(-1)?.changeSeq ?? 0;

    store.takePending(job.runId, 10);
    const at = new Date().toISOString();
    const [a, b, c] = events.map((e) => e.eventId);
    store.settle([
      { eventId: a ?? '', result: { state: 'confirmed' }, at },
      { eventId: b ?? '', result: { state: 'failed', reason: 'X' }, at },
      { eventId: c ?? '', result: { state: 'unknown', reason: 'Y' }, at },
    ]);
    const changed = store.publications(job.runId, cursor, 100);
    expect(changed.map((p) => [p.state, p.attempts, p.error])).toEqual([
      ['confirmed', 1, null],
      ['failed', 1, 'X'],
      ['unknown', 1, 'Y'],
    ]);
  });

  it('classifies interrupted work honestly after a restart', () => {
    const store = new AcademicStore(':memory:');
    const job = request(3);
    store.createJob(job);
    store.takePending(job.runId, 1);
    expect(store.recoverInterrupted()).toBe(3);
    expect(store.job(job.runId)).toMatchObject({
      state: 'done',
      pending: 0,
      failed: 2,
      unknown: 1,
      confirmed: 0,
    });
  });

  it('cancels only what was not sent yet', () => {
    const store = new AcademicStore(':memory:');
    const job = request(3);
    store.createJob(job);
    store.takePending(job.runId, 1);
    store.cancelJob(job.runId);
    expect(store.job(job.runId)).toMatchObject({ state: 'cancelled', pending: 1, failed: 2 });
  });

  it('reopens failed and unknown publications with the same event IDs, and nothing else', () => {
    const store = new AcademicStore(':memory:');
    const job = request(3);
    const ids = store.createJob(job).events.map((e) => e.eventId);
    expect(() => store.reopenJob(job.runId)).toThrow(/running/);
    store.takePending(job.runId, 10);
    const at = new Date().toISOString();
    const [a = '', b = '', c = ''] = ids;
    store.settle([
      { eventId: a, result: { state: 'confirmed' }, at },
      { eventId: b, result: { state: 'failed', reason: 'X' }, at },
      { eventId: c, result: { state: 'unknown', reason: 'Y' }, at },
    ]);
    store.finishJob(job.runId);
    expect(store.reopenJob(job.runId)).toBe(2);
    expect(store.job(job.runId)).toMatchObject({ state: 'running', pending: 2, confirmed: 1 });
    expect(store.takePending(job.runId, 10).map((e) => e.eventId)).toEqual([b, c]);
    expect(store.publications(job.runId, 0, 10)).toHaveLength(3);
  });

  it('does not retry a cancelled job', () => {
    const store = new AcademicStore(':memory:');
    const job = request(1);
    store.createJob(job);
    store.cancelJob(job.runId);
    expect(() => store.reopenJob(job.runId)).toThrow(/cancelled/);
  });
});
