import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, onTestFailed } from 'vitest';
import { CAMPUS_PERIOD_ID } from '@campusflow/event-contracts';
import { compose, eventually, management } from '../support/compose.ts';
import {
  api as labApi,
  control,
  get,
  queueDepth,
  services,
  sql,
  startRun,
  untilRun,
} from '../support/lab.ts';
import { ORIGIN, studentToken, userToken, type Portal } from '../support/sso.ts';

const api = (portal: Portal) => `${ORIGIN[portal]}/api/portal/v1`;
const FINANCE = ['finance-campus-1', 'finance-campus-2', 'finance-campus-3'];
const CONSUMERS = [...FINANCE, 'notification-campus', 'analytics-campus', 'lms-campus'];
const STORES = {
  finance: { service: 'finance-campus-1', db: '/data/finance.db', table: 'tuition_fees' },
  notification: {
    service: 'notification-campus',
    db: '/data/notification.db',
    table: 'notifications',
  },
  analytics: { service: 'analytics-campus', db: '/data/analytics.db', table: 'enrollment_facts' },
  lms: { service: 'lms-campus', db: '/data/lms.db', table: 'course_members' },
} as const;
type Application = keyof typeof STORES;
const APPLICATIONS = Object.keys(STORES) as Application[];

interface Enrollment {
  enrollmentId: string;
  eventId: string;
  courseId: string;
  credits: number;
  delivery: 'confirmed' | 'queued';
  attempts: number;
}
type Part<T> = { available: boolean; data: T; reason?: string };
interface Overview {
  enrollments: Part<Enrollment[]>;
  fees: Part<{ items: { eventId: string; amountVnd: number }[]; totalVnd: number }>;
  notifications: Part<{ eventId: string; notificationId: string; readAt: string | null }[]>;
  lms: Part<{ eventId: string; courseId: string }[]>;
}

async function call<T>(
  portal: Portal,
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const response = await fetch(api(portal) + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as T };
}
/** As the student themself, signed in to the student portal. */
const asStudent = async <T>(studentId: string, method: string, path: string, body?: unknown) =>
  call<T>('student', await studentToken(studentId), method, `/students/${studentId}${path}`, body);
const enroll = (studentId: string, courseId: string, clientRequestId: string = randomUUID()) =>
  asStudent<Enrollment>(studentId, 'POST', '/enrollments', { courseId, clientRequestId });
const overview = async (studentId: string) =>
  (await asStudent<Overview>(studentId, 'GET', '/overview')).body;

/** Event IDs an application stored, read inside its own container. */
async function stored(application: Application, eventIds: readonly string[]): Promise<string[]> {
  const { service, db, table } = STORES[application];
  const marks = eventIds.map(() => '?').join(', ');
  const rows = await sql<{ event_id: string }>(
    service,
    db,
    `SELECT event_id FROM ${table} WHERE run_id = ? AND event_id IN (${marks})`,
    CAMPUS_PERIOD_ID,
    ...eventIds,
  );
  return rows.map((row) => row.event_id);
}

const everywhere = (eventIds: readonly string[], timeoutMs = 30_000) =>
  eventually(
    `${eventIds.length} event(s) in all four applications`,
    () => Promise.all(APPLICATIONS.map((application) => stored(application, eventIds))),
    (lists) => lists.every((list) => list.length === eventIds.length),
    timeoutMs,
  );

const queued = (eventId: string) =>
  sql<{ state: string; attempts: number; event_json: string }>(
    'academic',
    '/data/academic.db',
    'SELECT state, attempts, event_json FROM campus_publications WHERE event_id = ?',
    eventId,
  ).then((rows) => rows[0]);

/** Every test takes students nobody else uses, so the suite can be rerun on the same data. */
let nextStudent = 0;
async function freshStudent(): Promise<string> {
  for (;;) {
    nextStudent += 1;
    const studentId = `DEMO-STU-${String(nextStudent).padStart(4, '0')}`;
    const rows = await sql(
      'academic',
      '/data/academic.db',
      'SELECT 1 FROM campus_enrollments WHERE student_id = ?',
      studentId,
    );
    if (rows.length === 0) return studentId;
    if (nextStudent >= 250) throw new Error('No unused student left: run pnpm test:clean');
  }
}

const allConsuming = () =>
  eventually(
    'portal consumers',
    () => services('campus'),
    (list) =>
      list.length === CONSUMERS.length && list.every((s) => s.status?.state === 'consuming'),
    60_000,
  );
const publisherReady = () =>
  eventually(
    'Academic connected to /campus',
    () => get<{ academic: { publisherReady?: { campus?: boolean } } }>('/health'),
    ({ academic }) => academic.publisherReady?.campus === true,
    60_000,
  );

describe('portal on the real broker', () => {
  beforeAll(async () => {
    const names = ['demo-api', 'academic', 'portal-api', 'finance-worker-1', 'finance-pubsub'];
    const labs = ['notification', 'analytics'];
    await compose('up', '-d', '--build', '--wait', 'keycloak', ...names, ...labs, ...CONSUMERS);
    for (const id of CONSUMERS) await control('campus', id, 'resume');
    await allConsuming();
    await publisherReady();
  });

  afterEach(async () => {
    await compose('unpause', 'rabbitmq').catch(() => undefined);
    await compose('start', 'rabbitmq');
    await eventually(
      'healthy broker',
      () => compose('ps', '--format', '{{.Health}}', 'rabbitmq'),
      (health) => health === 'healthy',
      60_000,
    );
    await compose('up', '-d', '--wait', 'demo-api', 'academic', 'portal-api', ...CONSUMERS);
    for (const id of CONSUMERS) await control('campus', id, 'resume');
    await allConsuming();
    await publisherReady();
  });

  const dump = () =>
    onTestFailed(async () => {
      console.error('services', JSON.stringify(await services('campus').catch(String)));
      console.error('academic', await compose('logs', '--tail', '15', 'academic').catch(String));
    });

  it('P01 one enrollment appears once in each of the four applications, same event ID', async () => {
    dump();
    const student = await freshStudent();
    const { status, body } = await enroll(student, 'DEMO-C02');
    expect(status).toBe(201);
    expect(body).toMatchObject({ courseId: 'DEMO-C02', credits: 4, delivery: 'confirmed' });
    expect(await everywhere([body.eventId])).toEqual(APPLICATIONS.map(() => [body.eventId]));

    const view = await overview(student);
    expect(view.fees.data).toMatchObject({
      totalVnd: 2_000_000,
      items: [{ eventId: body.eventId, amountVnd: 2_000_000 }],
    });
    expect(view.notifications.data.map((n) => n.eventId)).toEqual([body.eventId]);
    expect(view.lms.data).toMatchObject([{ eventId: body.eventId, courseId: 'DEMO-C02' }]);

    // Mark as read is idempotent and only for the owner.
    const [notification] = view.notifications.data;
    const read = `/notifications/${notification?.notificationId}/read`;
    expect((await asStudent(student, 'POST', read)).status).toBe(200);
    const first = (await overview(student)).notifications.data[0]?.readAt;
    expect(first).not.toBeNull();
    await asStudent(student, 'POST', read);
    expect((await overview(student)).notifications.data[0]?.readAt).toBe(first);
    expect((await asStudent('DEMO-STU-0250', 'POST', read)).status).toBe(404);
  });

  it('P02 a duplicate enrollment is refused; a double click is one enrollment', async () => {
    const student = await freshStudent();
    const requestId = randomUUID();
    const clicks = await Promise.all([1, 2, 3].map(() => enroll(student, 'DEMO-C01', requestId)));
    expect(new Set(clicks.map((c) => c.body.eventId)).size).toBe(1);
    expect(clicks.every((c) => c.status === 201)).toBe(true);
    expect(await enroll(student, 'DEMO-C01')).toMatchObject({
      status: 409,
      body: { error: { code: 'ALREADY_ENROLLED' } },
    });
    const eventId = clicks[0]?.body.eventId ?? '';
    await everywhere([eventId]);
    expect((await overview(student)).fees.data.items).toHaveLength(1);
  });

  it('P03 the credit limit refuses the enrollment and no event leaves Academic', async () => {
    const student = await freshStudent();
    // 4 + 4 + 4 + 3 + 3 + 3 + 3 = 24 credits
    for (const n of ['02', '06', '08', '01', '03', '04', '05']) {
      expect((await enroll(student, `DEMO-C${n}`)).status).toBe(201);
    }
    expect(await enroll(student, 'DEMO-C12')).toMatchObject({
      status: 409,
      body: { error: { code: 'CREDIT_LIMIT', details: { taken: 24, credits: 1, limit: 24 } } },
    });
    const view = await overview(student);
    expect(view.enrollments.data).toHaveLength(7);
    await everywhere(view.enrollments.data.map((e) => e.eventId));
    expect((await overview(student)).fees.data.totalVnd).toBe(12_000_000);
    expect(await enroll(student, 'NOPE')).toMatchObject({ status: 404 });
  });

  it('P04 broker down: the enrollment is kept and delivered by itself afterwards', async () => {
    dump();
    const student = await freshStudent();
    await compose('stop', 'rabbitmq');
    const { status, body } = await enroll(student, 'DEMO-C03');
    expect(status).toBe(201);
    expect(body.delivery).toBe('queued');
    const before = await queued(body.eventId);
    expect(before?.state).not.toBe('confirmed');
    expect((await overview(student)).enrollments.data[0]).toMatchObject({ delivery: 'queued' });

    await compose('start', 'rabbitmq');
    await everywhere([body.eventId], 90_000); // nobody asked for a retry
    const after = await eventually(
      'confirmed publication',
      () => queued(body.eventId),
      (row) => row?.state === 'confirmed',
    );
    expect(after?.attempts).toBeGreaterThanOrEqual(2);
    expect(after?.event_json).toBe(before?.event_json); // same event, same ID
  });

  it('P05 LMS down: the others finish, the portal says so, and LMS catches up', async () => {
    dump();
    const student = await freshStudent();
    await compose('stop', 'lms-campus');
    const { body } = await enroll(student, 'DEMO-C04');
    for (const application of ['finance', 'notification', 'analytics'] as const) {
      await eventually(
        `${application} done without LMS`,
        () => stored(application, [body.eventId]),
        (ids) => ids.length === 1,
      );
    }
    const down = await overview(student);
    expect(down.lms).toMatchObject({ available: false });
    expect(down.lms.data).toBeUndefined(); // unknown, not an empty list
    expect(down.fees.data.items).toHaveLength(1);
    expect(await queueDepth('/campus', 'lms.events')).toEqual({
      ready: 1,
      unacked: 0,
      consumers: 0,
    });

    await compose('start', 'lms-campus');
    await everywhere([body.eventId], 60_000);
    expect((await overview(student)).lms).toMatchObject({
      available: true,
      data: [{ eventId: body.eventId }],
    });

    // Paused but reachable: the list is known and simply does not contain the course yet.
    await control('campus', 'lms-campus', 'pause');
    const second = (await enroll(student, 'DEMO-C07')).body;
    await eventually(
      'fee while LMS is paused',
      () => stored('finance', [second.eventId]),
      (ids) => ids.length === 1,
    );
    expect((await overview(student)).lms).toMatchObject({
      available: true,
      data: [{ eventId: body.eventId }],
    });
    await control('campus', 'lms-campus', 'resume');
    await everywhere([second.eventId]);
  });

  it('P06 60 concurrent enrollments: 60 unique fees, several workers', async () => {
    dump();
    const students: string[] = [];
    while (students.length < 60) students.push(await freshStudent());
    for (const student of students) await studentToken(student); // sign in before the clock runs
    const results = await Promise.all(students.map((student) => enroll(student, 'DEMO-C06')));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const ids = results.map((r) => r.body.eventId);
    expect(new Set(ids).size).toBe(60);
    for (const list of await everywhere(ids)) expect(new Set(list)).toEqual(new Set(ids));
    const marks = ids.map(() => '?').join(', ');
    const workers = await sql<{ worker_id: string; n: number }>(
      'finance-campus-1',
      '/data/finance.db',
      `SELECT worker_id, COUNT(*) AS n FROM processed_events WHERE event_id IN (${marks})
       GROUP BY worker_id`,
      ...ids,
    );
    expect(workers.reduce((total, w) => total + w.n, 0)).toBe(60);
    expect(workers.length).toBeGreaterThanOrEqual(2);
    console.log('P06 workers', JSON.stringify(workers));
  });

  it('P07 Academic killed with queued events: the relay continues after restart', async () => {
    dump();
    const student = await freshStudent();
    await compose('stop', 'rabbitmq');
    const first = (await enroll(student, 'DEMO-C09')).body;
    const second = (await enroll(student, 'DEMO-C10')).body;
    expect([first.delivery, second.delivery]).toEqual(['queued', 'queued']);
    await compose('kill', 'academic');
    await compose('start', 'rabbitmq');
    await compose('start', 'academic');
    await everywhere([first.eventId, second.eventId], 90_000);
    // One record per event in every application, whatever the number of sends.
    for (const application of APPLICATIONS) {
      expect(await stored(application, [first.eventId, second.eventId])).toHaveLength(2);
    }
    expect((await overview(student)).fees.data.items).toHaveLength(2);
  });

  it('P09 confirm lost: the automatic resend is a duplicate, skipped everywhere', async () => {
    dump();
    const student = await freshStudent();
    await compose('pause', 'rabbitmq');
    const { body } = await enroll(student, 'DEMO-C12');
    expect(body.delivery).toBe('queued');
    expect((await queued(body.eventId))?.state).toBe('unknown');
    await compose('unpause', 'rabbitmq');
    await everywhere([body.eventId], 60_000);
    const settled = await eventually(
      'confirmed after the resend',
      () => queued(body.eventId),
      (row) => row?.state === 'confirmed',
      60_000,
    );
    expect(settled?.attempts).toBeGreaterThanOrEqual(2);
    // The first copy had arrived after all, so every application saw the event again.
    const skipped = await eventually(
      'duplicates skipped by all four applications',
      () =>
        sql<{ service: string }>(
          'demo-api',
          '/data/monitoring.db',
          "SELECT DISTINCT service FROM event_logs WHERE event_id = ? AND stage = 'DUPLICATE_SKIPPED'",
          body.eventId,
        ),
      (rows) => rows.length === 4,
    );
    expect(skipped.map((row) => row.service).sort()).toEqual(
      APPLICATIONS.map((application) => `${application}-campus`).sort(),
    );
    for (const application of APPLICATIONS) {
      expect(await stored(application, [body.eventId])).toHaveLength(1);
    }
  });

  it('P08 the portal and the labs never see each other', async () => {
    const student = await freshStudent();
    const portalEvent = (await enroll(student, 'DEMO-C11')).body.eventId;
    await everywhere([portalEvent]);
    const mqRun = await startRun({ lab: 'mq', count: 5 });
    const psRun = await startRun({ lab: 'pubsub', count: 5 });
    await untilRun(mqRun, 'MQ completed', (s) => s.state === 'completed');
    await untilRun(psRun, 'Pub/Sub completed', (s) => s.state === 'completed');

    for (const { service, db, table } of [
      { service: 'finance-worker-1', db: '/data/finance.db', table: 'tuition_fees' },
      { service: 'finance-pubsub', db: '/data/finance.db', table: 'tuition_fees' },
      { service: 'notification', db: '/data/notification.db', table: 'notifications' },
      { service: 'analytics', db: '/data/analytics.db', table: 'enrollment_facts' },
    ]) {
      const query = `SELECT 1 FROM ${table} WHERE run_id = ?`;
      expect(await sql(service, db, query, CAMPUS_PERIOD_ID)).toEqual([]);
    }
    for (const application of APPLICATIONS) {
      const { service, db, table } = STORES[application];
      const query = `SELECT 1 FROM ${table} WHERE run_id <> ?`;
      expect(await sql(service, db, query, CAMPUS_PERIOD_ID)).toEqual([]);
    }
    const bindings = await management<{ destination: string }[]>(
      `exchanges/${encodeURIComponent('/campus')}/campus.events/bindings/source`,
    );
    expect(bindings.map((b) => b.destination).sort()).toEqual(
      APPLICATIONS.map((a) => `${a}.events`).sort(),
    );
    // Runs exist only for the two labs.
    expect((await labApi('POST', '/runs', { lab: 'campus', count: 1 })).status).toBe(400);
  });

  it('serves the office views, and refuses foreign origins like the rest of the API', async () => {
    const finance = await userToken('finance', 'taichinh');
    const training = await userToken('training', 'daotao');
    const fees = await call<{ total: number; totalVnd: number; items: { courseId: string }[] }>(
      'finance',
      finance,
      'GET',
      '/finance/fees?limit=5',
    );
    const [row] = await sql<{ n: number; amount: number }>(
      'finance-campus-1',
      '/data/finance.db',
      'SELECT COUNT(*) AS n, SUM(amount_vnd) AS amount FROM tuition_fees',
    );
    expect(fees.body).toMatchObject({ total: row?.n, totalVnd: row?.amount });
    expect(fees.body.items.every((item) => item.courseId.startsWith('DEMO-C'))).toBe(true);

    const stats = await call<{
      stats: Part<{ total: number; courses: { courseId: string; registrations: number }[] }>;
    }>('training', training, 'GET', '/training/stats');
    const academic = await sql<{ course_id: string; n: number }>(
      'academic',
      '/data/academic.db',
      'SELECT course_id, COUNT(*) AS n FROM campus_enrollments GROUP BY course_id',
    );
    expect(
      Object.fromEntries(stats.body.stats.data.courses.map((c) => [c.courseId, c.registrations])),
    ).toEqual(Object.fromEntries(academic.map((c) => [c.course_id, c.n])));
    const queue = await call<{ queued: number }>(
      'training',
      training,
      'GET',
      '/training/enrollments?queuedOnly=true',
    );
    expect(queue.body.queued).toBe(0);

    const foreign = await fetch(`${api('finance')}/finance/fees`, {
      headers: { origin: 'https://evil.example', authorization: `Bearer ${finance}` },
    });
    expect(foreign.status).toBe(403);
    expect((await call('finance', finance, 'GET', '/nope')).status).toBe(404);
    expect((await call('finance', finance, 'GET', '/finance/fees?limit=0')).status).toBe(400);
  });
});
