/** Pure run lifecycle rules (docs/03). Everything here is derived from recorded facts. */

export type RunState =
  'created' | 'publishing' | 'waiting' | 'completed' | 'partial_failed' | 'failed' | 'cancelled';

export const ACTIVE_STATES: readonly RunState[] = ['publishing', 'waiting'];

export interface RunFacts {
  requested: number;
  jobRunning: boolean;
  pending: number;
  confirmed: number;
  failed: number;
  unknown: number;
  /** (confirmed event, expected destination) pairs with no committed outcome. */
  missingOutcomes: number;
  /** Subset of missing pairs whose delivery was rejected, so no outcome will come. */
  rejectedOutcomes: number;
}

/**
 * Next state of a run that is publishing or waiting. An offline consumer only leaves outcomes
 * missing: the run waits without a deadline and never fails because of elapsed time.
 */
export function nextRunState(facts: RunFacts): RunState {
  const settled = facts.confirmed + facts.failed + facts.unknown;
  if (facts.jobRunning || facts.pending > 0 || settled < facts.requested) return 'publishing';
  if (facts.missingOutcomes > facts.rejectedOutcomes) return 'waiting';
  if (facts.confirmed === 0) return 'failed';
  const clean = facts.failed === 0 && facts.unknown === 0 && facts.rejectedOutcomes === 0;
  return clean ? 'completed' : 'partial_failed';
}

/** Nearest-rank percentile of an unsorted list; null when there is nothing to measure. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? null;
}
