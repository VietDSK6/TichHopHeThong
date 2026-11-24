import type { Lab } from '@campusflow/event-contracts';

export interface ServiceEntry {
  id: string;
  /** Name used in this service's event logs. */
  logName: string;
  lab: Lab;
  destination: string;
  url: string;
  /** Not expected to be running unless its Compose profile is active. */
  optional: boolean;
}

const mqWorker = (n: number): ServiceEntry => ({
  id: `finance-worker-${n}`,
  logName: 'finance-mq',
  lab: 'mq',
  destination: 'finance',
  url: `http://finance-worker-${n}:3100`,
  optional: false,
});

const subscriber = (id: string, destination: string, optional = false): ServiceEntry => ({
  id,
  logName: id,
  lab: 'pubsub',
  destination,
  url: `http://${id}:3100`,
  optional,
});

/**
 * Fixed allowlist of controllable consumers. Control requests name an ID from this list; a
 * URL or command never comes from a request. Expected run destinations do NOT come from here:
 * they are read from live broker bindings. The optional LMS entry lets the dashboard observe
 * that subscriber once it exists; the publisher has no such list.
 */
export const SERVICES: readonly ServiceEntry[] = [
  mqWorker(1),
  mqWorker(2),
  mqWorker(3),
  subscriber('finance-pubsub', 'finance'),
  subscriber('notification', 'notification'),
  subscriber('analytics', 'analytics'),
  subscriber('lms', 'lms', true),
];

export const servicesOf = (lab: Lab): ServiceEntry[] => SERVICES.filter((s) => s.lab === lab);

export const servicesFor = (lab: Lab, destination: string): ServiceEntry[] =>
  servicesOf(lab).filter((s) => s.destination === destination);
