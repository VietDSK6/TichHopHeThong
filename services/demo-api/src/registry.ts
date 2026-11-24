import type { EventLab } from '@campusflow/event-contracts';

export interface ServiceEntry {
  id: string;
  /** Name used in this service's event logs. */
  logName: string;
  lab: EventLab;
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

const portal = (id: string, destination: string): ServiceEntry => ({
  id,
  logName: `${destination}-campus`,
  lab: 'campus',
  destination,
  url: `http://${id}:3100`,
  optional: false,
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
  portal('finance-campus-1', 'finance'),
  portal('finance-campus-2', 'finance'),
  portal('finance-campus-3', 'finance'),
  portal('notification-campus', 'notification'),
  portal('analytics-campus', 'analytics'),
  portal('lms-campus', 'lms'),
];

export const servicesOf = (lab: EventLab): ServiceEntry[] => SERVICES.filter((s) => s.lab === lab);

export const servicesFor = (lab: EventLab, destination: string): ServiceEntry[] =>
  servicesOf(lab).filter((s) => s.destination === destination);
