/**
 * Test-only publisher for messages that Academic would never send: invalid bodies, repeated
 * events, and events carrying a fault gate. It is not part of any service.
 */
import { randomUUID } from 'node:crypto';
import { LAB_EXCHANGES, type Lab, type StudentEnrolledEvent } from '@campusflow/event-contracts';
import { ConfirmPublisher } from '@campusflow/rabbitmq-client';
import { eventually, TEST_ENV } from './compose.ts';

const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

export const newEvent = (lab: Lab): StudentEnrolledEvent => ({
  eventId: randomUUID(),
  eventType: 'student.enrolled',
  eventVersion: 1,
  runId: randomUUID(),
  lab,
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

/** Publish raw bodies to a lab exchange; resolves once the broker confirmed every one. */
export async function publishRaw(
  lab: Lab,
  bodies: readonly string[],
  headers: Record<string, unknown> = {},
): Promise<void> {
  const { vhost, exchange, routingKey } = LAB_EXCHANGES[lab];
  const publisher = new ConfirmPublisher({
    broker: {
      hostname: '127.0.0.1',
      port: Number(TEST_ENV.AMQP_PORT),
      username: TEST_ENV.RABBITMQ_USER,
      password: TEST_ENV.RABBITMQ_PASSWORD,
    },
    vhost,
    name: 'raw-test-publisher',
    log: silent,
  });
  publisher.start();
  try {
    await eventually(
      'raw publisher',
      () => Promise.resolve(publisher.ready),
      (ready) => ready,
    );
    for (const body of bodies) {
      const result = await publisher.publish({
        exchange,
        routingKey,
        content: Buffer.from(body),
        messageId: randomUUID(),
        type: 'student.enrolled',
        headers,
      });
      if (result.state !== 'confirmed') throw new Error(`raw publish: ${JSON.stringify(result)}`);
    }
  } finally {
    await publisher.stop();
  }
}
