import type {
  Lab,
  LogRecord,
  LogStage,
  Outcome,
  Publication,
  PublicationState,
} from '@campusflow/event-contracts';
import { openDatabase, transaction, type Database } from '@campusflow/service-kit';
import { ACTIVE_STATES, type RunState } from './run-state.ts';

/**
 * Monitoring database: run control plus copies of what Academic and the consumers report over
 * HTTP. It is never the source of business truth and never reads another service's file.
 */
const MIGRATIONS = [
  `
  CREATE TABLE runs (
    run_id            TEXT PRIMARY KEY,
    client_request_id TEXT UNIQUE,
    lab               TEXT NOT NULL,
    state             TEXT NOT NULL,
    reason            TEXT,
    config_json       TEXT NOT NULL,
    destinations_json TEXT NOT NULL,
    job_running       INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL,
    started_at        TEXT,
    finished_at       TEXT
  );
  CREATE TABLE event_logs (
    seq          INTEGER PRIMARY KEY AUTOINCREMENT,
    log_id       TEXT NOT NULL UNIQUE,
    run_id       TEXT,
    event_id     TEXT,
    service      TEXT NOT NULL,
    worker_id    TEXT,
    attempt_id   TEXT,
    stage        TEXT NOT NULL,
    at           TEXT NOT NULL,
    details_json TEXT NOT NULL
  );
  CREATE INDEX event_logs_run ON event_logs (run_id, seq);
  CREATE INDEX event_logs_event ON event_logs (run_id, event_id, stage);
  CREATE TABLE observed_publications (
    event_id    TEXT PRIMARY KEY,
    run_id      TEXT NOT NULL,
    state       TEXT NOT NULL,
    attempts    INTEGER NOT NULL,
    occurred_at TEXT NOT NULL,
    settled_at  TEXT,
    error       TEXT,
    event_json  TEXT NOT NULL,
    change_seq  INTEGER NOT NULL
  );
  CREATE INDEX observed_publications_run ON observed_publications (run_id, change_seq);
  CREATE TABLE observed_outcomes (
    run_id       TEXT NOT NULL,
    event_id     TEXT NOT NULL,
    destination  TEXT NOT NULL,
    effect_id    TEXT NOT NULL,
    worker_id    TEXT NOT NULL,
    attempt_id   TEXT NOT NULL,
    committed_at TEXT NOT NULL,
    PRIMARY KEY (run_id, event_id, destination)
  );
  `,
  `
  CREATE TABLE log_drops (
    received_at TEXT NOT NULL,
    service     TEXT NOT NULL,
    dropped     INTEGER NOT NULL
  );
  `,
];

export interface RunConfig {
  count: number;
  delayMs: number;
  selection?: { studentId: string; courseId: string } | undefined;
  /** Captured at start: worker set, prefetch and fee config as reported; null when offline. */
  services?: Record<string, unknown>;
  residualAtStart?: boolean;
}

export interface Run {
  runId: string;
  lab: Lab;
  state: RunState;
  reason: string | null;
  config: RunConfig;
  /** Preview until start, authoritative afterwards. */
  destinations: string[];
  jobRunning: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ExportEvent {
  eventId: string;
  publishState: string;
  publishAttempts: number;
  occurredAt: string;
  settledAt: string | null;
  error: string | null;
  outcomes: {
    destination: string;
    workerId: string;
    effectId: string;
    attemptId: string;
    committedAt: string;
  }[];
}

type Row = Record<string, unknown>;
const text = (value: unknown): string | null => (value === null ? null : String(value));

const toRun = (row: Row): Run => ({
  runId: String(row['run_id']),
  lab: row['lab'] as Lab,
  state: row['state'] as RunState,
  reason: text(row['reason']),
  config: JSON.parse(String(row['config_json'])) as RunConfig,
  destinations: JSON.parse(String(row['destinations_json'])) as string[],
  jobRunning: row['job_running'] === 1,
  createdAt: String(row['created_at']),
  startedAt: text(row['started_at']),
  finishedAt: text(row['finished_at']),
});

const toEventItem = (row: Row): Row => ({
  eventId: row['event_id'],
  publishState: row['state'],
  publishAttempts: row['attempts'],
  occurredAt: row['occurred_at'],
  settledAt: row['settled_at'],
  error: row['error'],
  successfulOutcomes: row['outcomes'],
});

const inList = (n: number): string => Array.from({ length: n }, () => '?').join(', ');

export class MonitoringStore {
  readonly #db: Database;

  constructor(path: string) {
    this.#db = openDatabase(path, MIGRATIONS);
  }

  close(): void {
    this.#db.close();
  }

  // Runs

  createRun(run: Run, clientRequestId: string | null): void {
    this.#db
      .prepare(
        `INSERT INTO runs (run_id, client_request_id, lab, state, config_json,
           destinations_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        run.runId,
        clientRequestId,
        run.lab,
        run.state,
        JSON.stringify(run.config),
        JSON.stringify(run.destinations),
        run.createdAt,
      );
  }

  run(runId: string): Run | null {
    const row = this.#db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId);
    return row ? toRun(row) : null;
  }

  runByClientRequest(clientRequestId: string): Run | null {
    const row = this.#db
      .prepare('SELECT * FROM runs WHERE client_request_id = ?')
      .get(clientRequestId);
    return row ? toRun(row) : null;
  }

  runs(lab: Lab | null): Run[] {
    return this.#db
      .prepare('SELECT * FROM runs WHERE (? IS NULL OR lab = ?) ORDER BY created_at DESC LIMIT 100')
      .all(lab, lab)
      .map(toRun);
  }

  activeRuns(lab: Lab | null = null): Run[] {
    return this.#db
      .prepare(
        `SELECT * FROM runs WHERE state IN (${inList(ACTIVE_STATES.length)})
         AND (? IS NULL OR lab = ?)`,
      )
      .all(...ACTIVE_STATES, lab, lab)
      .map(toRun);
  }

  /** created -> publishing, only if no other run of the lab is active. */
  startRun(runId: string, destinations: string[], config: RunConfig): boolean {
    return transaction(this.#db, () => {
      const run = this.run(runId);
      if (!run || run.state !== 'created' || this.activeRuns(run.lab).length > 0) return false;
      this.#db
        .prepare(
          `UPDATE runs SET state = 'publishing', job_running = 1, destinations_json = ?,
             config_json = ?, started_at = ? WHERE run_id = ?`,
        )
        .run(JSON.stringify(destinations), JSON.stringify(config), new Date().toISOString(), runId);
      return true;
    });
  }

  /** Never overwrites a run that stopped being active meanwhile (e.g. a concurrent cancel). */
  updateActive(runId: string, state: RunState, jobRunning: boolean): void {
    const active = ACTIVE_STATES.includes(state);
    this.#db
      .prepare(
        `UPDATE runs SET state = ?, job_running = ?, finished_at = ?
         WHERE run_id = ? AND state IN (${inList(ACTIVE_STATES.length)})`,
      )
      .run(
        state,
        jobRunning ? 1 : 0,
        active ? null : new Date().toISOString(),
        runId,
        ...ACTIVE_STATES,
      );
  }

  /** Reopen a run for an explicit retry, unless another run of the lab is active. */
  reopenRun(runId: string): boolean {
    return transaction(this.#db, () => {
      const run = this.run(runId);
      if (!run || this.activeRuns(run.lab).some((other) => other.runId !== runId)) return false;
      const { changes } = this.#db
        .prepare(
          `UPDATE runs SET state = 'publishing', job_running = 1, finished_at = NULL
           WHERE run_id = ? AND state IN ('waiting', 'partial_failed', 'failed')`,
        )
        .run(runId);
      return Number(changes) === 1;
    });
  }

  cancelRun(runId: string, reason: string): void {
    this.#db
      .prepare(
        `UPDATE runs SET state = 'cancelled', reason = ?, job_running = 0, finished_at = ?
         WHERE run_id = ? AND state IN ('created', ${inList(ACTIVE_STATES.length)})`,
      )
      .run(reason, new Date().toISOString(), runId, ...ACTIVE_STATES);
  }

  // Logs

  recordDroppedLogs(service: string, dropped: number): void {
    this.#db
      .prepare('INSERT INTO log_drops VALUES (?, ?, ?)')
      .run(new Date().toISOString(), service, dropped);
  }

  /** Log records that senders gave up on since a run started: its log counts may be low. */
  droppedLogsSince(startedAt: string): number {
    const row = this.#db
      .prepare('SELECT COALESCE(SUM(dropped), 0) AS n FROM log_drops WHERE received_at >= ?')
      .get(startedAt);
    return Number(row?.['n'] ?? 0);
  }

  /** Idempotent by log ID: a sender that missed our response may resend the batch. */
  ingestLogs(records: readonly LogRecord[]): number {
    return transaction(this.#db, () => {
      const insert = this.#db.prepare(
        `INSERT OR IGNORE INTO event_logs (log_id, run_id, event_id, service, worker_id,
           attempt_id, stage, at, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      let added = 0;
      for (const r of records) {
        const { changes } = insert.run(
          r.logId,
          r.runId,
          r.eventId,
          r.service,
          r.workerId,
          r.attemptId,
          r.stage,
          r.at,
          JSON.stringify(r.details),
        );
        added += Number(changes);
      }
      return added;
    });
  }

  logs(runId: string, afterSeq: number, limit: number): (LogRecord & { seq: number })[] {
    return this.#db
      .prepare('SELECT * FROM event_logs WHERE run_id = ? AND seq > ? ORDER BY seq LIMIT ?')
      .all(runId, afterSeq, limit)
      .map((row) => this.#toLog(row));
  }

  eventLogs(runId: string, eventId: string): (LogRecord & { seq: number })[] {
    return this.#db
      .prepare('SELECT * FROM event_logs WHERE run_id = ? AND event_id = ? ORDER BY seq')
      .all(runId, eventId)
      .map((row) => this.#toLog(row));
  }

  stageCounts(runId: string): Partial<Record<LogStage, number>> {
    const rows = this.#db
      .prepare('SELECT stage, COUNT(*) AS n FROM event_logs WHERE run_id = ? GROUP BY stage')
      .all(runId);
    return Object.fromEntries(rows.map((row) => [String(row['stage']), Number(row['n'])]));
  }

  // Publications and outcomes, copied from their owners

  upsertPublications(items: readonly Publication[]): void {
    transaction(this.#db, () => {
      const upsert = this.#db.prepare(
        `INSERT INTO observed_publications VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (event_id) DO UPDATE SET state = excluded.state,
           attempts = excluded.attempts, settled_at = excluded.settled_at,
           error = excluded.error, change_seq = excluded.change_seq`,
      );
      for (const p of items) {
        upsert.run(
          p.event.eventId,
          p.event.runId,
          p.state,
          p.attempts,
          p.event.occurredAt,
          p.settledAt,
          p.error,
          JSON.stringify(p.event),
          p.changeSeq,
        );
      }
    });
  }

  publicationCursor(runId: string): number {
    const row = this.#db
      .prepare('SELECT MAX(change_seq) AS seq FROM observed_publications WHERE run_id = ?')
      .get(runId);
    return Number(row?.['seq'] ?? 0);
  }

  publicationCounts(runId: string): Record<PublicationState, number> {
    const counts = { pending: 0, confirmed: 0, unknown: 0, failed: 0 };
    const rows = this.#db
      .prepare(
        'SELECT state, COUNT(*) AS n FROM observed_publications WHERE run_id = ? GROUP BY state',
      )
      .all(runId);
    for (const row of rows) counts[row['state'] as PublicationState] = Number(row['n']);
    return counts;
  }

  upsertOutcomes(destination: string, items: readonly Outcome[]): void {
    transaction(this.#db, () => {
      const insert = this.#db.prepare(
        'INSERT OR IGNORE INTO observed_outcomes VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      for (const o of items) {
        insert.run(
          o.runId,
          o.eventId,
          destination,
          o.effectId,
          o.workerId,
          o.attemptId,
          o.committedAt,
        );
      }
    });
  }

  outcomeCounts(runId: string): { destination: string; workerId: string; count: number }[] {
    return this.#db
      .prepare(
        `SELECT destination, worker_id, COUNT(*) AS n FROM observed_outcomes
         WHERE run_id = ? GROUP BY destination, worker_id ORDER BY destination, worker_id`,
      )
      .all(runId)
      .map((row) => ({
        destination: String(row['destination']),
        workerId: String(row['worker_id']),
        count: Number(row['n']),
      }));
  }

  /** Confirmed events without an outcome at this destination, and how many were rejected. */
  missingOutcomes(
    runId: string,
    destination: string,
    serviceNames: readonly string[],
  ): { missing: number; rejected: number } {
    const row = this.#db
      .prepare(
        `SELECT COUNT(*) AS missing, COALESCE(SUM(EXISTS (
             SELECT 1 FROM event_logs l WHERE l.run_id = p.run_id AND l.event_id = p.event_id
               AND l.stage = 'REJECTED' AND l.service IN (${inList(serviceNames.length)})
           )), 0) AS rejected
         FROM observed_publications p
         WHERE p.run_id = ? AND p.state = 'confirmed' AND NOT EXISTS (
           SELECT 1 FROM observed_outcomes o
           WHERE o.run_id = p.run_id AND o.event_id = p.event_id AND o.destination = ?)`,
      )
      .get(...serviceNames, runId, destination);
    return { missing: Number(row?.['missing'] ?? 0), rejected: Number(row?.['rejected'] ?? 0) };
  }

  timingFacts(runId: string): {
    firstConfirmedAt: string | null;
    lastCommitAt: string | null;
    latenciesMs: number[];
  } {
    const first = this.#db
      .prepare(
        `SELECT MIN(settled_at) AS at FROM observed_publications
         WHERE run_id = ? AND state = 'confirmed'`,
      )
      .get(runId);
    const rows = this.#db
      .prepare(
        `SELECT o.committed_at, p.occurred_at FROM observed_outcomes o
         JOIN observed_publications p ON p.event_id = o.event_id WHERE o.run_id = ?`,
      )
      .all(runId);
    const commits = rows.map((row) => String(row['committed_at'])).sort();
    return {
      firstConfirmedAt: text(first?.['at'] ?? null),
      lastCommitAt: commits.at(-1) ?? null,
      latenciesMs: rows.map(
        (row) => Date.parse(String(row['committed_at'])) - Date.parse(String(row['occurred_at'])),
      ),
    };
  }

  /** Numbered pages with filters, for the event table. */
  searchEvents(
    runId: string,
    filter: {
      search: string;
      state: PublicationState | null;
      outcome: 'complete' | 'missing' | null;
      expected: number;
    },
    offset: number,
    limit: number,
  ): { items: Row[]; total: number } {
    const outcomes = `(SELECT COUNT(*) FROM observed_outcomes o
      WHERE o.run_id = p.run_id AND o.event_id = p.event_id)`;
    const where = `p.run_id = ? AND (? IS NULL OR p.state = ?) AND instr(p.event_id, ?) > 0
      AND (? IS NULL OR (${outcomes} >= ?) = (? = 'complete'))`;
    const params = [
      runId,
      filter.state,
      filter.state,
      filter.search.toLowerCase(),
      filter.outcome,
      filter.expected,
      filter.outcome,
    ];
    const total = this.#db
      .prepare(`SELECT COUNT(*) AS n FROM observed_publications p WHERE ${where}`)
      .get(...params);
    const rows = this.#db
      .prepare(
        `SELECT p.*, ${outcomes} AS outcomes FROM observed_publications p
         WHERE ${where} ORDER BY p.rowid LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);
    return { items: rows.map(toEventItem), total: Number(total?.['n'] ?? 0) };
  }

  lastLogSeq(runId: string): number {
    const row = this.#db
      .prepare('SELECT MAX(seq) AS seq FROM event_logs WHERE run_id = ?')
      .get(runId);
    return Number(row?.['seq'] ?? 0);
  }

  events(runId: string, cursor: number, limit: number): { items: Row[]; next: number } {
    const rows = this.#db
      .prepare(
        `SELECT p.rowid AS seq, p.*, (
           SELECT COUNT(*) FROM observed_outcomes o
           WHERE o.run_id = p.run_id AND o.event_id = p.event_id) AS outcomes
         FROM observed_publications p
         WHERE p.run_id = ? AND p.rowid > ? ORDER BY p.rowid LIMIT ?`,
      )
      .all(runId, cursor, limit);
    return {
      items: rows.map(toEventItem),
      next: Number(rows.at(-1)?.['seq'] ?? cursor),
    };
  }

  exportEvents(runId: string): ExportEvent[] {
    const outcomes = new Map<string, ExportEvent['outcomes']>();
    const outcomeRows = this.#db
      .prepare('SELECT * FROM observed_outcomes WHERE run_id = ? ORDER BY committed_at')
      .all(runId);
    for (const row of outcomeRows) {
      const eventId = String(row['event_id']);
      const list = outcomes.get(eventId) ?? [];
      list.push({
        destination: String(row['destination']),
        workerId: String(row['worker_id']),
        effectId: String(row['effect_id']),
        attemptId: String(row['attempt_id']),
        committedAt: String(row['committed_at']),
      });
      outcomes.set(eventId, list);
    }
    return this.#db
      .prepare('SELECT * FROM observed_publications WHERE run_id = ? ORDER BY rowid')
      .all(runId)
      .map((row) => ({
        eventId: String(row['event_id']),
        publishState: String(row['state']),
        publishAttempts: Number(row['attempts']),
        occurredAt: String(row['occurred_at']),
        settledAt: text(row['settled_at']),
        error: text(row['error']),
        outcomes: outcomes.get(String(row['event_id'])) ?? [],
      }));
  }

  event(runId: string, eventId: string): Row | null {
    const row = this.#db
      .prepare('SELECT * FROM observed_publications WHERE run_id = ? AND event_id = ?')
      .get(runId, eventId);
    if (!row) return null;
    const outcomes = this.#db
      .prepare(
        `SELECT destination, effect_id, worker_id, attempt_id, committed_at
         FROM observed_outcomes WHERE run_id = ? AND event_id = ? ORDER BY destination`,
      )
      .all(runId, eventId);
    return {
      event: JSON.parse(String(row['event_json'])) as unknown,
      publication: {
        state: row['state'],
        attempts: row['attempts'],
        settledAt: row['settled_at'],
        error: row['error'],
      },
      outcomes: outcomes.map((o) => ({
        destination: o['destination'],
        effectId: o['effect_id'],
        workerId: o['worker_id'],
        attemptId: o['attempt_id'],
        committedAt: o['committed_at'],
      })),
      logs: this.eventLogs(runId, eventId),
    };
  }

  #toLog(row: Row): LogRecord & { seq: number } {
    return {
      seq: Number(row['seq']),
      logId: String(row['log_id']),
      runId: text(row['run_id']),
      eventId: text(row['event_id']),
      service: String(row['service']),
      workerId: text(row['worker_id']),
      attemptId: text(row['attempt_id']),
      stage: row['stage'] as LogStage,
      at: String(row['at']),
      details: JSON.parse(String(row['details_json'])) as Record<string, unknown>,
    };
  }
}
