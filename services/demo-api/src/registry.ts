import type { Lab } from '@campusflow/event-contracts';

export interface ServiceEntry {
  id: string;
  lab: Lab;
  destination: string;
  url: string;
  /** Not expected to be running unless its Compose profile is active. */
  optional: boolean;
}

/**
 * Fixed allowlist of controllable consumers. Control requests name an ID from this list; a
 * URL or command never comes from a request. Expected run destinations do NOT come from here:
 * they are read from live broker bindings.
 */
export const SERVICES: readonly ServiceEntry[] = [1, 2, 3].map((n) => ({
  id: `finance-worker-${n}`,
  lab: 'mq' as const,
  destination: 'finance',
  url: `http://finance-worker-${n}:3100`,
  optional: false,
}));

export const servicesOf = (lab: Lab): ServiceEntry[] => SERVICES.filter((s) => s.lab === lab);
