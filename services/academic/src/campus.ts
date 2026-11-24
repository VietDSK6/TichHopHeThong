import { randomUUID } from 'node:crypto';
import {
  CAMPUS_PERIOD_ID,
  LAB_EXCHANGES,
  studentEnrolledEventSchema,
  type CampusEnrollment,
  type StudentEnrolledEvent,
} from '@campusflow/event-contracts';
import {
  errorMessage,
  type ConfirmPublisher,
  type PublishResult,
} from '@campusflow/rabbitmq-client';
import { HttpError, transaction, type Database, type EventLogger } from '@campusflow/service-kit';
import { SEMESTER } from './fixtures.ts';

/** Business rule of the portal (fictional): credits one student may take in a semester. */
export const MAX_CREDITS = 24;

/** Longer than a publisher confirm timeout, so an attempt in progress is never repeated. */
const LEASE_MS = 10_000;
const BACKOFF_MS = [2_000, 4_000, 8_000, 16_000, 30_000];
const RELAY_INTERVAL_MS = 1_000;
const RELAY_BATCH = 50;

const iso = (ms: number): string => new Date(ms).toISOString();

const SELECT_ENROLLMENT = `
  SELECT e.*, s.display_name, c.title, c.credits, p.event_id, p.state, p.attempts, p.error,
         p.settled_at
  FROM campus_enrollments e
  JOIN students s ON s.student_id = e.student_id
  JOIN courses c ON c.course_id = e.course_id
  JOIN campus_publications p ON p.enrollment_id = e.enrollment_id`;

const toEnrollment = (row: Record<string, unknown>): CampusEnrollment => ({
  enrollmentId: String(row['enrollment_id']),
  eventId: String(row['event_id']),
  studentId: String(row['student_id']),
  studentName: String(row['display_name']),
  courseId: String(row['course_id']),
  courseTitle: String(row['title']),
  credits: Number(row['credits']),
  semester: String(row['semester']),
  enrolledAt: String(row['created_at']),
  // Whatever is not confirmed yet is still in the relay's hands.
  delivery: row['state'] === 'confirmed' ? 'confirmed' : 'queued',
  attempts: Number(row['attempts']),
  deliveryError: row['error'] === null ? null : String(row['error']),
});

export interface EnrollRequest {
  studentId: string;
  courseId: string;
  clientRequestId: string;
}

/**
 * Enrollments of the portal, in their own tables: lab runs never see them. An enrollment and
 * the intent to publish it are one transaction, so neither can exist without the other.
 */
export class CampusStore {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db;
    this.#now = now;
  }

  enroll(request: EnrollRequest): { created: boolean; enrollment: CampusEnrollment } {
    const { studentId, courseId, clientRequestId } = request;
    return transaction(this.#db, () => {
      const repeated = this.#find('e.client_request_id = ?', clientRequestId);
      if (repeated) {
        if (repeated.studentId !== studentId || repeated.courseId !== courseId) {
          throw new HttpError(409, 'REQUEST_ID_REUSED', 'This request ID was used differently');
        }
        return { created: false, enrollment: repeated };
      }

      const course = this.#db
        .prepare('SELECT credits FROM courses WHERE course_id = ?')
        .get(courseId);
      const student = this.#db
        .prepare('SELECT 1 FROM students WHERE student_id = ?')
        .get(studentId);
      if (!course || !student) {
        throw new HttpError(404, 'UNKNOWN_FIXTURE', 'Unknown student or course');
      }
      const mine = this.listByStudent(studentId);
      if (mine.some((enrollment) => enrollment.courseId === courseId)) {
        throw new HttpError(409, 'ALREADY_ENROLLED', 'Already enrolled in this course');
      }
      const credits = Number(course['credits']);
      const taken = mine.reduce((total, enrollment) => total + enrollment.credits, 0);
      if (taken + credits > MAX_CREDITS) {
        throw new HttpError(409, 'CREDIT_LIMIT', `At most ${MAX_CREDITS} credits per semester`, {
          taken,
          credits,
          limit: MAX_CREDITS,
        });
      }

      const now = this.#now();
      const event = studentEnrolledEventSchema.parse({
        eventId: randomUUID(),
        eventType: 'student.enrolled',
        eventVersion: 1,
        runId: CAMPUS_PERIOD_ID,
        lab: 'campus',
        source: 'academic-service',
        occurredAt: iso(now),
        payload: { enrollmentId: randomUUID(), studentId, courseId, semester: SEMESTER, credits },
      });
      const { enrollmentId } = event.payload;
      this.#db
        .prepare('INSERT INTO campus_enrollments VALUES (?, ?, ?, ?, ?, ?)')
        .run(enrollmentId, studentId, courseId, SEMESTER, clientRequestId, iso(now));
      // The caller publishes right away: that is attempt 1, leased so the relay leaves it alone.
      this.#db
        .prepare(
          `INSERT INTO campus_publications
             (event_id, enrollment_id, event_json, state, attempts, created_at, next_attempt_at)
           VALUES (?, ?, ?, 'pending', 1, ?, ?)`,
        )
        .run(event.eventId, enrollmentId, JSON.stringify(event), iso(now), iso(now + LEASE_MS));
      const enrollment = this.#find('e.enrollment_id = ?', enrollmentId);
      if (!enrollment) throw new Error('enrollment vanished inside its own transaction');
      return { created: true, enrollment };
    });
  }

  event(eventId: string): StudentEnrolledEvent {
    const row = this.#db
      .prepare('SELECT event_json FROM campus_publications WHERE event_id = ?')
      .get(eventId);
    return studentEnrolledEventSchema.parse(JSON.parse(String(row?.['event_json'])));
  }

  /** Take due publications and lease them. The stored event is reused: same event ID forever. */
  takeDue(limit: number): StudentEnrolledEvent[] {
    return transaction(this.#db, () => {
      const now = this.#now();
      const rows = this.#db
        .prepare(
          `SELECT event_id, event_json FROM campus_publications
           WHERE state <> 'confirmed' AND next_attempt_at <= ?
           ORDER BY created_at, rowid LIMIT ?`,
        )
        .all(iso(now), limit);
      const lease = this.#db.prepare(
        `UPDATE campus_publications SET attempts = attempts + 1, next_attempt_at = ?
         WHERE event_id = ?`,
      );
      return rows.map((row) => {
        lease.run(iso(now + LEASE_MS), String(row['event_id']));
        return studentEnrolledEventSchema.parse(JSON.parse(String(row['event_json'])));
      });
    });
  }

  settle(eventId: string, result: PublishResult): void {
    transaction(this.#db, () => {
      const row = this.#db
        .prepare('SELECT attempts FROM campus_publications WHERE event_id = ?')
        .get(eventId);
      const attempts = Number(row?.['attempts'] ?? 1);
      const backoff = BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length) - 1] ?? 30_000;
      const now = this.#now();
      // A confirmed publication is final; a late failure report must not reopen it.
      this.#db
        .prepare(
          `UPDATE campus_publications SET state = ?, settled_at = ?, error = ?, next_attempt_at = ?
           WHERE event_id = ? AND state <> 'confirmed'`,
        )
        .run(
          result.state,
          iso(now),
          result.state === 'confirmed' ? null : result.reason,
          iso(now + backoff),
          eventId,
        );
    });
  }

  listByStudent(studentId: string): CampusEnrollment[] {
    return this.#db
      .prepare(
        `${SELECT_ENROLLMENT} WHERE e.student_id = ? ORDER BY e.created_at DESC, e.rowid DESC`,
      )
      .all(studentId)
      .map(toEnrollment);
  }

  listByEvents(eventIds: readonly string[]): CampusEnrollment[] {
    if (eventIds.length === 0) return [];
    const marks = eventIds.map(() => '?').join(', ');
    return this.#db
      .prepare(`${SELECT_ENROLLMENT} WHERE p.event_id IN (${marks})`)
      .all(...eventIds)
      .map(toEnrollment);
  }

  recent(
    limit: number,
    offset: number,
    queuedOnly: boolean,
  ): {
    items: CampusEnrollment[];
    total: number;
    queued: number;
  } {
    const where = queuedOnly ? "WHERE p.state <> 'confirmed'" : '';
    const items = this.#db
      .prepare(
        `${SELECT_ENROLLMENT} ${where} ORDER BY e.created_at DESC, e.rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset)
      .map(toEnrollment);
    const counts = this.#db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(state <> 'confirmed'), 0) AS queued
         FROM campus_publications`,
      )
      .get();
    const queued = Number(counts?.['queued'] ?? 0);
    return { items, total: queuedOnly ? queued : Number(counts?.['total'] ?? 0), queued };
  }

  enrolledCounts(): Map<string, number> {
    const rows = this.#db
      .prepare('SELECT course_id, COUNT(*) AS n FROM campus_enrollments GROUP BY course_id')
      .all();
    return new Map(rows.map((row) => [String(row['course_id']), Number(row['n'])]));
  }

  #find(condition: string, value: string): CampusEnrollment | null {
    const row = this.#db.prepare(`${SELECT_ENROLLMENT} WHERE ${condition}`).get(value);
    return row ? toEnrollment(row) : null;
  }
}

/**
 * Publishes portal events and keeps retrying the ones that were not confirmed, with the same
 * event ID. Delivery is at least once: a message that had arrived after all is a duplicate,
 * which the consumers skip. The labs keep their explicit, manual retry.
 */
export class CampusRelay {
  readonly #store: CampusStore;
  readonly #publisher: ConfirmPublisher;
  readonly #log: EventLogger;
  #timer: NodeJS.Timeout | null = null;
  #running = false;

  constructor(store: CampusStore, publisher: ConfirmPublisher, log: EventLogger) {
    this.#store = store;
    this.#publisher = publisher;
    this.#log = log;
  }

  start(): void {
    this.#timer = setInterval(() => void this.#sweep(), RELAY_INTERVAL_MS);
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
  }

  async publish(event: StudentEnrolledEvent): Promise<PublishResult> {
    const { exchange, routingKey } = LAB_EXCHANGES.campus;
    const result = await this.#publisher.publish({
      exchange,
      routingKey,
      content: Buffer.from(JSON.stringify(event)),
      messageId: event.eventId,
      type: event.eventType,
    });
    this.#store.settle(event.eventId, result);
    const stage = {
      confirmed: 'PUBLISH_CONFIRMED',
      failed: 'PUBLISH_FAILED',
      unknown: 'PUBLISH_UNKNOWN',
    } as const;
    this.#log.stage(stage[result.state], {
      runId: event.runId,
      eventId: event.eventId,
      details: result.state === 'confirmed' ? {} : { reason: result.reason },
    });
    return result;
  }

  async #sweep(): Promise<void> {
    // Without a connection every attempt would fail at once and only inflate the counters.
    if (this.#running || !this.#publisher.ready) return;
    this.#running = true;
    try {
      const due = this.#store.takeDue(RELAY_BATCH);
      await Promise.all(due.map((event) => this.publish(event)));
    } catch (error) {
      this.#log.error('campus relay failed', { error: errorMessage(error) });
    } finally {
      this.#running = false;
    }
  }
}
