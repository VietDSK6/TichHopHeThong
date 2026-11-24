/**
 * One-shot topology initialization. Creates the vhosts, then declares the exchanges plus the
 * base queues and bindings, so events can be published before any subscriber is online.
 * Safe to rerun. The Pub/Sub lab's LMS is deliberately absent: it declares
 * itself. The portal's LMS is part of the portal from the start.
 */
import {
  BASE_PUBSUB_DESTINATIONS,
  CAMPUS_DESTINATIONS,
  LAB_EXCHANGES,
} from '@campusflow/event-contracts';
import {
  assertMqTopology,
  assertSubscription,
  errorMessage,
  openConnection,
  type BrokerConfig,
} from '@campusflow/rabbitmq-client';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const broker: BrokerConfig = {
  hostname: required('RABBITMQ_HOST'),
  port: Number(process.env['RABBITMQ_PORT'] ?? 5672),
  username: required('RABBITMQ_USER'),
  password: required('RABBITMQ_PASSWORD'),
};
const managementUrl = required('RABBITMQ_MANAGEMENT_URL');
const authorization = `Basic ${Buffer.from(`${broker.username}:${broker.password}`).toString('base64')}`;

async function put(path: string, body: unknown): Promise<void> {
  const response = await fetch(`${managementUrl}/api/${path}`, {
    method: 'PUT',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`PUT ${path} -> ${response.status} ${await response.text()}`);
}

async function main(): Promise<void> {
  for (const { vhost } of Object.values(LAB_EXCHANGES)) {
    const name = encodeURIComponent(vhost);
    await put(`vhosts/${name}`, {});
    await put(`permissions/${name}/${encodeURIComponent(broker.username)}`, {
      configure: '.*',
      write: '.*',
      read: '.*',
    });
  }

  const mq = await openConnection(broker, LAB_EXCHANGES.mq.vhost, 'topology-init');
  await assertMqTopology(await mq.createChannel());
  await mq.close();

  for (const [lab, destinations] of [
    ['pubsub', BASE_PUBSUB_DESTINATIONS],
    ['campus', CAMPUS_DESTINATIONS],
  ] as const) {
    const connection = await openConnection(broker, LAB_EXCHANGES[lab].vhost, 'topology-init');
    const channel = await connection.createChannel();
    for (const destination of destinations) await assertSubscription(channel, lab, destination);
    await connection.close();
  }
  console.log(JSON.stringify({ service: 'topology-init', message: 'topology ready' }));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ service: 'topology-init', error: errorMessage(error) }));
  process.exit(1);
});
