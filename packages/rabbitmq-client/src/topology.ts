import type { Channel } from 'amqplib';
import {
  LAB_EXCHANGES,
  MQ_QUEUE,
  pubsubQueueFor,
  type EventLab,
  type LabExchange,
} from '@campusflow/event-contracts';

const DURABLE_QUEUE = { durable: true, exclusive: false, autoDelete: false } as const;

async function assertExchange(channel: Channel, lab: LabExchange): Promise<void> {
  await channel.assertExchange(lab.exchange, lab.type, { durable: true, autoDelete: false });
}

async function assertBoundQueue(channel: Channel, lab: EventLab, queue: string): Promise<void> {
  const definition = LAB_EXCHANGES[lab];
  await assertExchange(channel, definition);
  await channel.assertQueue(queue, DURABLE_QUEUE);
  await channel.bindQueue(queue, definition.exchange, definition.routingKey);
}

/** MQ lab: every Finance worker asserts and consumes the same queue. */
export const assertMqTopology = (channel: Channel): Promise<void> =>
  assertBoundQueue(channel, 'mq', MQ_QUEUE);

/** A subscriber asserts only its own queue and binding. */
export const assertSubscription = (
  channel: Channel,
  lab: 'pubsub' | 'campus',
  destination: string,
): Promise<void> => assertBoundQueue(channel, lab, pubsubQueueFor(destination));
