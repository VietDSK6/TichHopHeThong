import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  clampDelay,
  destinationFromPubsubQueue,
  parseStudentEnrolled,
  pubsubQueueFor,
} from '../src/index.ts';

const valid = () => ({
  eventId: randomUUID(),
  eventType: 'student.enrolled',
  eventVersion: 1,
  runId: randomUUID(),
  lab: 'mq',
  source: 'academic-service',
  occurredAt: '2026-11-24T02:15:00.000Z',
  payload: {
    enrollmentId: randomUUID(),
    studentId: 'DEMO-STU-0001',
    courseId: 'DEMO-C01',
    semester: '2026-2027-1',
    credits: 3,
  },
});
const parse = (body: unknown) => parseStudentEnrolled(Buffer.from(JSON.stringify(body)), 'mq');

describe('student.enrolled v1', () => {
  it('accepts a valid event', () => {
    const body = valid();
    expect(parse(body)).toEqual({ ok: true, event: body });
  });

  it('tolerates additive fields by stripping them', () => {
    const body = valid();
    expect(parse({ ...body, note: 'extra' })).toEqual({ ok: true, event: body });
  });

  it.each([
    ['unknown type', { eventType: 'student.dropped' }],
    ['unknown version', { eventVersion: 2 }],
    ['bad event ID', { eventId: 'not-a-uuid' }],
    ['timestamp without timezone', { occurredAt: '2026-11-24T02:15:00' }],
    ['wrong source', { source: 'someone-else' }],
  ])('rejects %s', (_name, change) => {
    expect(parse({ ...valid(), ...change }).ok).toBe(false);
  });

  it.each([0, 7, 2.5, '3'])('rejects credits %s', (credits) => {
    const body = valid();
    expect(parse({ ...body, payload: { ...body.payload, credits } }).ok).toBe(false);
  });

  it('rejects an event for the other lab but keeps its real IDs', () => {
    const body = { ...valid(), lab: 'pubsub' };
    expect(parse(body)).toEqual({
      ok: false,
      reason: 'LAB_MISMATCH expected mq',
      eventId: body.eventId,
      runId: body.runId,
    });
  });

  it('never fabricates IDs for unreadable messages', () => {
    const result = parseStudentEnrolled(Buffer.from('{oops'), 'mq');
    expect(result).toEqual({ ok: false, reason: 'INVALID_JSON', eventId: null, runId: null });
    expect(parse({ ...valid(), eventId: 'x' })).toMatchObject({ ok: false, eventId: null });
    expect(parse(null)).toMatchObject({ ok: false, eventId: null, runId: null });
  });
});

describe('topology helpers', () => {
  it('maps destinations to queues and back', () => {
    expect(destinationFromPubsubQueue(pubsubQueueFor('lms'))).toBe('lms');
    expect(destinationFromPubsubQueue('finance.tasks')).toBeNull();
  });

  it.each([
    [300, 300],
    [5_000, 1_000],
    [-1, 0],
    [NaN, 0],
    ['300', 0],
    [undefined, 0],
  ])('clamps delay %s to %s', (input, expected) => {
    expect(clampDelay(input)).toBe(expected);
  });
});
