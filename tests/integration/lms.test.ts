import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest';
import { publisherFingerprint } from '../../experiments/publisher-fingerprint.ts';
import { compose, docker, eventually, management } from '../support/compose.ts';
import { allEvents, control, get, services, startRun, summary, untilRun } from '../support/lab.ts';
import { BASE, consuming, drained, eventIdsIn, SUBSCRIBERS } from '../support/pubsub.ts';

const LMS = { service: 'lms', db: '/data/lms.db', table: 'course_members' };
const EXCHANGE = encodeURIComponent('/pubsub-lab') + '/academic.events';

const boundQueues = async () =>
  (await management<{ destination: string }[]>(`exchanges/${EXCHANGE}/bindings/source`))
    .map((b) => b.destination)
    .sort();

/** Return the test broker to its base topology. Only ever touches the test project. */
async function removeLms(): Promise<void> {
  await compose('--profile', 'lms', 'rm', '--stop', '--force', 'lms');
  await management(`queues/${encodeURIComponent('/pubsub-lab')}/lms.events`, 'DELETE');
}

describe('T08 LMS is added without changing the publisher', () => {
  beforeAll(async () => {
    const names = BASE.map((destination) => SUBSCRIBERS[destination].service);
    await compose('up', '-d', '--build', '--wait', 'keycloak', 'demo-api', 'academic', ...names);
    await removeLms();
    for (const name of names) await control('pubsub', name, 'resume');
    await consuming(names);
    await drained(BASE);
  });

  afterAll(removeLms);

  it('gives 400 outcomes for new events and leaves the publisher and old runs unchanged', async () => {
    onTestFailed(async () => {
      console.error('services', JSON.stringify(await services('pubsub').catch(String)));
      console.error('bindings', JSON.stringify(await boundQueues().catch(String)));
    });
    expect(await boundQueues()).not.toContain('lms.events');
    const publisherBefore = await publisherFingerprint(compose, docker);

    const oldRun = await startRun({ lab: 'pubsub', count: 100 });
    const oldDone = await untilRun(oldRun, 'old run completed', (s) => s.state === 'completed');
    expect(oldDone).toMatchObject({ expectedOutcomes: 300, successfulOutcomes: 300 });

    await compose('--profile', 'lms', 'up', '-d', '--build', '--no-deps', '--wait', 'lms');
    await consuming(['lms']);
    await eventually('LMS binding', boundQueues, (queues) => queues.includes('lms.events'));
    expect(await boundQueues()).toEqual([...BASE, 'lms'].map((d) => `${d}.events`).sort());

    const newRun = await startRun({ lab: 'pubsub', count: 100 });
    const newDone = await untilRun(newRun, 'new run completed', (s) => s.state === 'completed');
    expect(newDone).toMatchObject({
      confirmedEvents: 100,
      expectedOutcomes: 400,
      successfulOutcomes: 400,
      successfulByDestination: { finance: 100, notification: 100, analytics: 100, lms: 100 },
      telemetryIncomplete: false,
    });
    const published = new Set((await allEvents(newRun)).map((e) => e.eventId));
    for (const target of [LMS, ...BASE.map((destination) => SUBSCRIBERS[destination])]) {
      const ids = await eventIdsIn(target, newRun);
      expect(ids).toHaveLength(100);
      expect(new Set(ids)).toEqual(published);
    }

    // Late subscriber is not replay: LMS has nothing from the earlier run.
    expect(await eventIdsIn(LMS, oldRun)).toEqual([]);
    expect(await summary(oldRun)).toMatchObject({
      state: 'completed',
      expectedOutcomes: 300,
      successfulOutcomes: 300,
      successfulByDestination: oldDone.successfulByDestination,
    });

    // Same code, same container, same process start, same source.
    const publisherAfter = await publisherFingerprint(compose, docker);
    expect(publisherAfter).toEqual(publisherBefore);
    console.log('T08 publisher before', JSON.stringify(publisherBefore));
    console.log('T08 publisher after ', JSON.stringify(publisherAfter));
    console.log('T08 outcomes', JSON.stringify(newDone.successfulByDestination));
  });

  it('keeps the LMS subscription while it is stopped, so a new run waits for it', async () => {
    await compose('--profile', 'lms', 'stop', 'lms');
    const runId = await startRun({ lab: 'pubsub', count: 5 });
    await untilRun(
      runId,
      'base subscribers done, LMS missing',
      (s) => s.state === 'waiting' && s.successfulOutcomes === 15,
    );
    expect((await get<{ destinations: string[] }>('/labs/pubsub/topology')).destinations).toContain(
      'lms',
    );
    await compose('--profile', 'lms', 'start', 'lms');
    const done = await untilRun(runId, 'completed', (s) => s.state === 'completed');
    expect(done.successfulOutcomes).toBe(20);
    expect(await eventIdsIn(LMS, runId)).toHaveLength(5);
  });
});
