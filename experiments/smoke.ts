/**
 * Broker smoke test against the running RabbitMQ: `pnpm smoke`.
 * Works in its own `/smoke` vhost, created here and removed at the end, so the lab vhosts
 * are never touched.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { ConfirmPublisher, ConsumerRuntime, openConnection } from '@campusflow/rabbitmq-client';

const VHOST = '/smoke';
const EXCHANGE = 'smoke.direct';
const QUEUE = 'smoke.queue';
const KEY = 'student.enrolled';

const username = process.env['RABBITMQ_USER'] ?? '';
const password = process.env['RABBITMQ_PASSWORD'] ?? '';
const port = Number(process.env['AMQP_PORT'] ?? 5672);
const managementPort = Number(process.env['RABBITMQ_MANAGEMENT_PORT'] ?? 15672);
const broker = { hostname: '127.0.0.1', port, username, password };

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

async function management(method: string, path: string, body?: unknown): Promise<void> {
  const response = await fetch(`http://127.0.0.1:${managementPort}/api/${path}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}`);
}

async function until(what: string, condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${what}`);
    await sleep(50);
  }
}

const ok = (message: string): void => console.log(`  ok  ${message}`);
const newEvent = () => ({
  eventId: randomUUID(),
  eventType: 'student.enrolled',
  eventVersion: 1,
  runId: randomUUID(),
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
});

const vhostPath = encodeURIComponent(VHOST);
await management('PUT', `vhosts/${vhostPath}`, {});
await management('PUT', `permissions/${vhostPath}/${encodeURIComponent(username)}`, {
  configure: '.*',
  write: '.*',
  read: '.*',
});

const stages: string[] = [];
const seen = new Set<string>();
let failNext = false;
const consumer = new ConsumerRuntime({
  broker,
  vhost: VHOST,
  name: 'smoke-consumer',
  lab: 'mq',
  queue: QUEUE,
  prefetch: 1,
  log: silent,
  stage: (stage) => stages.push(stage),
  retryDelaysMs: [10, 10],
  assertTopology: async (channel) => {
    await channel.assertExchange(EXCHANGE, 'direct', { durable: true });
    await channel.assertQueue(QUEUE, { durable: true });
    await channel.bindQueue(QUEUE, EXCHANGE, KEY);
  },
  process: (event) => {
    if (failNext) throw new Error('simulated database failure');
    const duplicate = seen.has(event.eventId);
    seen.add(event.eventId);
    return { duplicate, details: {} };
  },
});
const publisher = new ConfirmPublisher({
  broker,
  vhost: VHOST,
  name: 'smoke-publisher',
  log: silent,
});

const publish = (body: unknown, messageId: string = randomUUID(), routingKey = KEY) =>
  publisher.publish({
    exchange: EXCHANGE,
    routingKey,
    content: Buffer.from(JSON.stringify(body)),
    messageId,
    type: 'student.enrolled',
  });
const countStage = (stage: string): number => stages.filter((s) => s === stage).length;

try {
  const event = newEvent();
  assert.deepEqual(await publish(event), { state: 'failed', reason: 'BROKER_UNAVAILABLE' });
  ok('publish without a connection is reported as failed, not as success');

  consumer.start();
  publisher.start();
  await until(
    'consumer and publisher ready',
    () => stages.includes('SERVICE_READY') && publisher.ready,
  );
  ok('consumer ready after basic.consume, publisher connected');

  assert.deepEqual(await publish(event, event.eventId), { state: 'confirmed' });
  await until('ACK', () => countStage('ACK_SENT') === 1);
  assert.deepEqual(stages.slice(-3), ['RECEIVED', 'EFFECT_COMMITTED', 'ACK_SENT']);
  ok('confirm -> RECEIVED -> EFFECT_COMMITTED -> ACK_SENT, in that order');

  await publish(event, event.eventId);
  await until('duplicate', () => countStage('DUPLICATE_SKIPPED') === 1);
  assert.equal(countStage('EFFECT_COMMITTED'), 1);
  ok('same event ID again: duplicate skipped, still one effect');

  await publish({ ...newEvent(), eventVersion: 99 });
  await until('reject', () => countStage('REJECTED') === 1);
  ok('invalid event rejected once, no requeue');

  const unroutable = await publish(newEvent(), randomUUID(), 'no.such.key');
  assert.equal(unroutable.state, 'failed');
  assert.match(unroutable.state === 'failed' ? unroutable.reason : '', /UNROUTABLE/);
  ok('unroutable message is detected through basic.return');

  await consumer.pause();
  assert.equal(consumer.state, 'paused');
  const received = countStage('RECEIVED');
  await publish(newEvent());
  await sleep(500);
  assert.equal(countStage('RECEIVED'), received);
  await consumer.resume();
  await until('backlog drained', () => countStage('EFFECT_COMMITTED') === 2);
  ok('paused consumer receives nothing; resume drains the backlog');

  failNext = true;
  await publish(newEvent());
  await until('paused_error', () => consumer.state === 'paused_error');
  await until('requeue', () => countStage('NACK_SENT') === 1);
  await sleep(500);
  assert.equal(countStage('PROCESSING_FAILED'), 1);
  failNext = false;
  await consumer.resume();
  await until('recovered', () => countStage('EFFECT_COMMITTED') === 3);
  ok('persistent failure stops the consumer (no hot loop); resume processes the message');

  await until('all settled', () => consumer.inFlight === 0);
  const probe = await openConnection(broker, VHOST, 'smoke-probe');
  const { messageCount } = await (await probe.createChannel()).checkQueue(QUEUE);
  await probe.close();
  assert.equal(messageCount, 0);
  ok('queue is empty at the end');
  console.log('SMOKE PASSED');
} finally {
  await consumer.stop();
  await publisher.stop();
  await management('DELETE', `vhosts/${vhostPath}`);
}
