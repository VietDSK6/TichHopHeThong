import { randomUUID } from 'node:crypto';
import {
  studentEnrolledEventSchema,
  type Publication,
  type PublicationState,
  type PublishJob,
  type PublishJobRequest,
  type StudentEnrolledEvent,
} from '@campusflow/event-contracts';
import type { PublishResult } from '@campusflow/rabbitmq-client';
import { HttpError, openDatabase, transaction, type Database } from '@campusflow/service-kit';
import { COURSES, pairAt, SEMESTER, STUDENTS, type Course, type Student } from './fixtures.ts';

const MIGRATIONS = [
  `
  CREATE TABLE students (
    student_id   TEXT PRIMARY KEY,
    display_name TEXT NOT NULL
  );
  CREATE TABLE courses (
    course_id TEXT PRIMARY KEY,
    title     TEXT NOT NULL,
    credits   INTEGER NOT NULL CHECK (credits BETWEEN 1 AND 6)
  );
  CREATE TABLE publish_jobs (
    run_id      TEXT PRIMARY KEY,
    lab         TEXT NOT NULL,
    requested   INTEGER NOT NULL,
    delay_ms    INTEGER NOT NULL,
    state       TEXT NOT NULL CHECK (state IN ('running', 'done', 'cancelled')),
    created_at  TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE TABLE enrollments (
    enrollment_id TEXT PRIMARY KEY,
    run_id        TEXT NOT NULL REFERENCES publish_jobs(run_id),
    student_id    TEXT NOT NULL REFERENCES students(student_id),
    course_id     TEXT NOT NULL REFERENCES courses(course_id),
    semester      TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    UNIQUE (run_id, student_id, course_id, semester)
  );
  CREATE TABLE publications (
    event_id      TEXT PRIMARY KEY,
    enrollment_id TEXT NOT NULL UNIQUE REFERENCES enrollments(enrollment_id),
    run_id        TEXT NOT NULL REFERENCES publish_jobs(run_id),
    event_json    TEXT NOT NULL,
    state         TEXT NOT NULL CHECK (state IN ('pending', 'confirmed', 'unknown', 'failed')),
    attempts      INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    settled_at    TEXT,
    error         TEXT,
    change_seq    INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX publications_change ON publications (change_seq);
  CREATE INDEX publications_run ON publications (run_id, change_seq);
  `,
  `
  CREATE TABLE campus_enrollments (
    enrollment_id     TEXT PRIMARY KEY,
    student_id        TEXT NOT NULL REFERENCES students(student_id),
    course_id         TEXT NOT NULL REFERENCES courses(course_id),
    semester          TEXT NOT NULL,
    client_request_id TEXT NOT NULL UNIQUE,
    created_at        TEXT NOT NULL,
    UNIQUE (student_id, course_id, semester)
  );
  CREATE TABLE campus_publications (
    event_id        TEXT PRIMARY KEY,
    enrollment_id   TEXT NOT NULL UNIQUE REFERENCES campus_enrollments(enrollment_id),
    event_json      TEXT NOT NULL,
    state           TEXT NOT NULL CHECK (state IN ('pending', 'confirmed', 'unknown', 'failed')),
    attempts        INTEGER NOT NULL,
    created_at      TEXT NOT NULL,
    next_attempt_at TEXT NOT NULL,
    settled_at      TEXT,
    error           TEXT
  );
  CREATE INDEX campus_publications_due ON campus_publications (state, next_attempt_at);
  `,
];

const NEXT_SEQ = '(SELECT COALESCE(MAX(change_seq), 0) + 1 FROM publications)';

export interface Settled {
  eventId: string;
  result: PublishResult;
  at: string;
}

export class AcademicStore {
  readonly #db: Database;

  /** The portal keeps its own tables in Academic's database. */
  get database(): Database {
    return this.#db;
  }

  constructor(path: string) {
    this.#db = openDatabase(path, MIGRATIONS);
    this.#seed();
  }

  close(): void {
    this.#db.close();
  }

  students(limit: number, offset: number): Student[] {
    return this.#db
      .prepare('SELECT * FROM students ORDER BY student_id LIMIT ? OFFSET ?')
      .all(limit, offset)
      .map((row) => ({
        studentId: String(row['student_id']),
        displayName: String(row['display_name']),
      }));
  }

  courses(): Course[] {
    return this.#db
      .prepare('SELECT * FROM courses ORDER BY course_id')
      .all()
      .map((row) => ({
        courseId: String(row['course_id']),
        title: String(row['title']),
        credits: Number(row['credits']),
      }));
  }

  /**
   * Enrollments and publication intents are written in one transaction, so an event always
   * has a stored enrollment. Repeating a run ID returns created = false and changes nothing.
   */
  createJob(request: PublishJobRequest): { created: boolean; events: StudentEnrolledEvent[] } {
    const { runId, lab, count, delayMs, selection } = request;
    const credits = new Map(this.courses().map((c) => [c.courseId, c.credits]));
    return transaction(this.#db, () => {
      if (this.job(runId)) return { created: false, events: [] };
      const now = new Date().toISOString();
      this.#db
        .prepare(`INSERT INTO publish_jobs VALUES (?, ?, ?, ?, 'running', ?, NULL)`)
        .run(runId, lab, count, delayMs, now);
      const insertEnrollment = this.#db.prepare(
        'INSERT INTO enrollments VALUES (?, ?, ?, ?, ?, ?)',
      );
      const insertPublication = this.#db.prepare(
        `INSERT INTO publications
           (event_id, enrollment_id, run_id, event_json, state, attempts, created_at, change_seq)
         VALUES (?, ?, ?, ?, 'pending', 0, ?, ${NEXT_SEQ})`,
      );

      const events: StudentEnrolledEvent[] = [];
      for (let i = 0; i < count; i += 1) {
        const { studentId, courseId } = selection ?? pairAt(i);
        const courseCredits = credits.get(courseId);
        if (courseCredits === undefined || !this.#studentExists(studentId)) {
          throw new HttpError(400, 'UNKNOWN_FIXTURE', 'Unknown student or course');
        }
        // Parsing here means an invalid event can never be stored or published.
        const event = studentEnrolledEventSchema.parse({
          eventId: randomUUID(),
          eventType: 'student.enrolled',
          eventVersion: 1,
          runId,
          lab,
          source: 'academic-service',
          occurredAt: new Date().toISOString(),
          payload: {
            enrollmentId: randomUUID(),
            studentId,
            courseId,
            semester: SEMESTER,
            credits: courseCredits,
          },
        });
        const { enrollmentId } = event.payload;
        insertEnrollment.run(enrollmentId, runId, studentId, courseId, SEMESTER, now);
        insertPublication.run(event.eventId, enrollmentId, runId, JSON.stringify(event), now);
        events.push(event);
      }
      return { created: true, events };
    });
  }

  job(runId: string): (PublishJob & { lab: 'mq' | 'pubsub'; delayMs: number }) | null {
    const row = this.#db.prepare('SELECT * FROM publish_jobs WHERE run_id = ?').get(runId);
    if (!row) return null;
    const counts: Record<PublicationState, number> = {
      pending: 0,
      confirmed: 0,
      failed: 0,
      unknown: 0,
    };
    const grouped = this.#db
      .prepare('SELECT state, COUNT(*) AS n FROM publications WHERE run_id = ? GROUP BY state')
      .all(runId);
    for (const group of grouped) counts[group['state'] as PublicationState] = Number(group['n']);
    return {
      runId,
      state: row['state'] as PublishJob['state'],
      requested: Number(row['requested']),
      lab: row['lab'] as 'mq' | 'pubsub',
      delayMs: Number(row['delay_ms']),
      ...counts,
    };
  }

  /** Count the attempt before sending, so a crash leaves evidence that it may have been sent. */
  takePending(runId: string, limit: number): StudentEnrolledEvent[] {
    return transaction(this.#db, () => {
      const rows = this.#db
        .prepare(
          `SELECT event_id, event_json FROM publications
           WHERE run_id = ? AND state = 'pending' ORDER BY change_seq LIMIT ?`,
        )
        .all(runId, limit);
      const mark = this.#db.prepare(
        `UPDATE publications SET attempts = attempts + 1, change_seq = ${NEXT_SEQ}
         WHERE event_id = ?`,
      );
      return rows.map((row) => {
        mark.run(String(row['event_id']));
        return studentEnrolledEventSchema.parse(JSON.parse(String(row['event_json'])));
      });
    });
  }

  settle(settled: Settled[]): void {
    transaction(this.#db, () => {
      const update = this.#db.prepare(
        `UPDATE publications SET state = ?, settled_at = ?, error = ?, change_seq = ${NEXT_SEQ}
         WHERE event_id = ?`,
      );
      for (const { eventId, result, at } of settled) {
        update.run(result.state, at, result.state === 'confirmed' ? null : result.reason, eventId);
      }
    });
  }

  finishJob(runId: string): void {
    this.#db
      .prepare(
        `UPDATE publish_jobs SET state = 'done', finished_at = ?
         WHERE run_id = ? AND state = 'running'`,
      )
      .run(new Date().toISOString(), runId);
  }

  /** Stops further publishing. Messages already sent are not recalled. */
  cancelJob(runId: string): void {
    transaction(this.#db, () => {
      this.#db
        .prepare(
          `UPDATE publish_jobs SET state = 'cancelled', finished_at = ?
           WHERE run_id = ? AND state = 'running'`,
        )
        .run(new Date().toISOString(), runId);
      if (this.job(runId)?.state !== 'cancelled') return;
      this.#closePending('attempts = 0', 'failed', 'CANCELLED', runId);
    });
  }

  /**
   * Put failed/unknown publications back to pending with their stored event, so a retry always
   * carries the same event ID. Returns how many will be resent.
   */
  reopenJob(runId: string): number {
    return transaction(this.#db, () => {
      const job = this.job(runId);
      if (!job) throw new HttpError(404, 'NOT_FOUND', 'No publish job for this run');
      if (job.state !== 'done') {
        throw new HttpError(409, 'JOB_NOT_RETRYABLE', `Publish job is ${job.state}`);
      }
      const rows = this.#db
        .prepare(
          `SELECT event_id FROM publications
           WHERE run_id = ? AND state IN ('failed', 'unknown') ORDER BY change_seq`,
        )
        .all(runId);
      if (rows.length === 0) return 0;
      const update = this.#db.prepare(
        `UPDATE publications SET state = 'pending', settled_at = NULL, error = NULL,
           change_seq = ${NEXT_SEQ} WHERE event_id = ?`,
      );
      for (const row of rows) update.run(String(row['event_id']));
      this.#db
        .prepare(`UPDATE publish_jobs SET state = 'running', finished_at = NULL WHERE run_id = ?`)
        .run(runId);
      return rows.length;
    });
  }

  /**
   * After a restart: what was never attempted certainly was not sent; anything attempted but
   * unsettled may have reached the broker. This is the documented gap without an outbox.
   */
  recoverInterrupted(): number {
    return transaction(this.#db, () => {
      const changed =
        this.#closePending('attempts = 0', 'failed', 'INTERRUPTED_BEFORE_SEND') +
        this.#closePending('attempts > 0', 'unknown', 'INTERRUPTED_BEFORE_CONFIRM');
      this.#db
        .prepare(`UPDATE publish_jobs SET state = 'done', finished_at = ? WHERE state = 'running'`)
        .run(new Date().toISOString());
      return changed;
    });
  }

  publications(runId: string, cursor: number, limit: number): Publication[] {
    return this.#db
      .prepare(
        `SELECT * FROM publications WHERE run_id = ? AND change_seq > ?
         ORDER BY change_seq LIMIT ?`,
      )
      .all(runId, cursor, limit)
      .map((row) => ({
        changeSeq: Number(row['change_seq']),
        event: studentEnrolledEventSchema.parse(JSON.parse(String(row['event_json']))),
        state: row['state'] as PublicationState,
        attempts: Number(row['attempts']),
        settledAt: row['settled_at'] === null ? null : String(row['settled_at']),
        error: row['error'] === null ? null : String(row['error']),
      }));
  }

  #closePending(
    condition: 'attempts = 0' | 'attempts > 0',
    state: 'failed' | 'unknown',
    reason: string,
    runId?: string,
  ): number {
    const rows = this.#db
      .prepare(
        `SELECT event_id FROM publications WHERE state = 'pending' AND ${condition}
         AND (? IS NULL OR run_id = ?)`,
      )
      .all(runId ?? null, runId ?? null);
    const update = this.#db.prepare(
      `UPDATE publications SET state = ?, settled_at = ?, error = ?, change_seq = ${NEXT_SEQ}
       WHERE event_id = ?`,
    );
    const now = new Date().toISOString();
    for (const row of rows) update.run(state, now, reason, String(row['event_id']));
    return rows.length;
  }

  #studentExists(studentId: string): boolean {
    return !!this.#db.prepare('SELECT 1 FROM students WHERE student_id = ?').get(studentId);
  }

  #seed(): void {
    transaction(this.#db, () => {
      const student = this.#db.prepare(
        `INSERT INTO students VALUES (?, ?)
         ON CONFLICT (student_id) DO UPDATE SET display_name = excluded.display_name`,
      );
      for (const s of STUDENTS) student.run(s.studentId, s.displayName);
      const course = this.#db.prepare(
        `INSERT INTO courses VALUES (?, ?, ?)
         ON CONFLICT (course_id) DO UPDATE SET title = excluded.title`,
      );
      for (const c of COURSES) course.run(c.courseId, c.title, c.credits);
    });
  }
}
