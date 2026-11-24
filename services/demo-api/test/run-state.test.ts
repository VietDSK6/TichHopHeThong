import { describe, expect, it } from 'vitest';
import { nextRunState, percentile, type RunFacts } from '../src/run-state.ts';

const facts = (change: Partial<RunFacts> = {}): RunFacts => ({
  requested: 10,
  jobRunning: false,
  pending: 0,
  confirmed: 10,
  failed: 0,
  unknown: 0,
  missingOutcomes: 0,
  rejectedOutcomes: 0,
  ...change,
});

describe('nextRunState', () => {
  it.each([
    ['job still running', { jobRunning: true }, 'publishing'],
    ['unsettled publications', { pending: 1, confirmed: 9 }, 'publishing'],
    ['publications not mirrored yet', { confirmed: 0 }, 'publishing'],
    ['offline consumer', { missingOutcomes: 10 }, 'waiting'],
    ['everything done', {}, 'completed'],
    ['one unknown publish', { confirmed: 9, unknown: 1 }, 'partial_failed'],
    ['one failed publish', { confirmed: 9, failed: 1 }, 'partial_failed'],
    ['failed publish, outcomes open', { confirmed: 9, failed: 1, missingOutcomes: 2 }, 'waiting'],
    ['rejected delivery', { missingOutcomes: 1, rejectedOutcomes: 1 }, 'partial_failed'],
    ['rejected plus open', { missingOutcomes: 2, rejectedOutcomes: 1 }, 'waiting'],
    ['nothing published', { confirmed: 0, failed: 10 }, 'failed'],
    ['nothing known', { confirmed: 0, unknown: 10 }, 'failed'],
  ] as const)('%s', (_name, change, expected) => {
    expect(nextRunState(facts(change))).toBe(expected);
  });
});

describe('percentile', () => {
  it('uses nearest rank and admits having no data', () => {
    const values = [5, 1, 4, 2, 3];
    expect(percentile(values, 50)).toBe(3);
    expect(percentile(values, 95)).toBe(5);
    expect(percentile([], 50)).toBeNull();
  });
});
