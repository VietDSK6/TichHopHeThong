import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CAMPUS_PERIOD_ID } from '@campusflow/event-contracts';
import { CampusStore, MAX_CREDITS } from '../src/campus.ts';
import { COURSES } from '../src/fixtures.ts';
import { AcademicStore } from '../src/store.ts';

const STUDENT = 'DEMO-STU-0001';
const setup = () => {
  const clock = { now: Date.parse('2026-11-24T00:00:00.000Z') };
  const academic = new AcademicStore(':memory:');
  return { clock, academic, campus: new CampusStore(academic.database, () => clock.now) };
};
const request = (courseId = 'DEMO-C01', studentId = STUDENT) => ({
  studentId,
  courseId,
  clientRequestId: randomUUID(),
});

describe('campus enrollment', () => {
  it('stores the enrollment and one event of the enrollment period', () => {
    const { campus } = setup();
    const { created, enrollment } = campus.enroll(request());
    expect(created).toBe(true);
    expect(enrollment).toMatchObject({ courseId: 'DEMO-C01', credits: 3, delivery: 'queued' });
    expect(campus.event(enrollment.eventId)).toMatchObject({
      lab: 'campus',
      runId: CAMPUS_PERIOD_ID,
      payload: { enrollmentId: enrollment.enrollmentId, studentId: STUDENT },
    });
  });

  it('answers a repeated request with the same enrollment', () => {
    const { campus } = setup();
    const r = request();
    const first = campus.enroll(r);
    const again = campus.enroll(r);
    expect(again.created).toBe(false);
    expect(again.enrollment.eventId).toBe(first.enrollment.eventId);
    expect(() => campus.enroll({ ...r, courseId: 'DEMO-C02' })).toThrow(/used differently/);
  });

  it('refuses a second enrollment in the same course and unknown fixtures', () => {
    const { campus } = setup();
    campus.enroll(request());
    expect(() => campus.enroll(request())).toThrow(/Already enrolled/);
    expect(() => campus.enroll(request('NOPE'))).toThrow(/Unknown/);
    expect(campus.enroll(request('DEMO-C01', 'DEMO-STU-0002')).created).toBe(true);
  });

  it('enforces the credit limit without storing anything', () => {
    const { campus } = setup();
    let taken = 0;
    for (const course of COURSES) {
      if (taken + course.credits <= MAX_CREDITS) {
        campus.enroll(request(course.courseId));
        taken += course.credits;
      } else {
        expect(() => campus.enroll(request(course.courseId))).toThrow(/At most 24/);
      }
    }
    expect(taken).toBeLessThanOrEqual(MAX_CREDITS);
    expect(campus.listByStudent(STUDENT).reduce((n, e) => n + e.credits, 0)).toBe(taken);
  });

  it('does not touch lab data', () => {
    const { campus, academic } = setup();
    campus.enroll(request());
    expect(academic.recoverInterrupted()).toBe(0);
    expect(campus.takeDue(10)).toEqual([]);
  });
});

describe('campus relay queue', () => {
  it('leaves a fresh publication to its first attempt, then takes it with the same event ID', () => {
    const { campus, clock } = setup();
    const { eventId } = campus.enroll(request()).enrollment;
    clock.now += 9_999;
    expect(campus.takeDue(10)).toEqual([]);
    clock.now += 1;
    expect(campus.takeDue(10).map((e) => e.eventId)).toEqual([eventId]);
    // Leased: a second sweep must not send it again in parallel.
    expect(campus.takeDue(10)).toEqual([]);
  });

  it('backs off after failures and stops after a confirm', () => {
    const { campus, clock } = setup();
    const { eventId } = campus.enroll(request()).enrollment;
    const failed = { state: 'failed', reason: 'BROKER_UNAVAILABLE' } as const;
    const waits: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      campus.settle(eventId, failed);
      const from = clock.now;
      while (campus.takeDue(10).length === 0) clock.now += 500;
      waits.push(clock.now - from);
    }
    expect(waits).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
    campus.settle(eventId, { state: 'confirmed' });
    clock.now += 3_600_000;
    expect(campus.takeDue(10)).toEqual([]);
    expect(campus.listByStudent(STUDENT)[0]).toMatchObject({
      delivery: 'confirmed',
      deliveryError: null,
    });
  });

  it('never reopens a confirmed publication', () => {
    const { campus, clock } = setup();
    const { eventId } = campus.enroll(request()).enrollment;
    campus.settle(eventId, { state: 'confirmed' });
    campus.settle(eventId, { state: 'unknown', reason: 'CONFIRM_TIMEOUT' });
    clock.now += 60_000;
    expect(campus.takeDue(10)).toEqual([]);
    expect(campus.recent(10, 0, true)).toMatchObject({ total: 0, queued: 0 });
  });
});
