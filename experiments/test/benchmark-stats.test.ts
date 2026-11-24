import { describe, expect, it } from 'vitest';
import { exclusionReason, median, summarize, type BenchmarkRun } from '../benchmark-stats.ts';

const run = (change: Partial<BenchmarkRun> = {}): BenchmarkRun => ({
  runId: 'r',
  workers: 1,
  repetition: 1,
  state: 'completed',
  excluded: null,
  confirmed: 10,
  outcomes: 10,
  attempts: 10,
  duplicates: 0,
  wallMs: 1000,
  firstConfirmToLastCommitMs: 990,
  throughputPerSecond: 10,
  latencyP50Ms: 500,
  latencyP95Ms: 900,
  distribution: { 'finance-worker-1': 10 },
  ...change,
});

describe('median', () => {
  it.each([
    [[], null],
    [[3], 3],
    [[9, 1, 5], 5],
    [[4, 1, 3, 2], 2.5],
  ])('of %j is %s', (values, expected) => {
    expect(median(values)).toBe(expected);
  });
});

describe('exclusionReason', () => {
  const reason = (change: Partial<BenchmarkRun>, residual = false) =>
    exclusionReason(run(change), 10, ['finance-worker-1'], residual);

  it('accepts a clean run', () => expect(reason({})).toBeNull());

  it.each([
    [{ state: 'waiting' }, /waiting/],
    [{ outcomes: 9 }, /incomplete/],
    [{ confirmed: 9 }, /incomplete/],
    [{ wallMs: null }, /timing/],
    [{ distribution: { 'finance-worker-1': 9, 'finance-worker-2': 1 } }, /finance-worker-2/],
  ])('excludes %j', (change, expected) => expect(reason(change)).toMatch(expected));

  it('excludes a run that started with messages left in the queue', () =>
    expect(reason({}, true)).toMatch(/not empty/));
});

describe('summarize', () => {
  it('uses only included runs and reports what was left out', () => {
    const [one, three] = summarize([
      run({ wallMs: 3000 }),
      run({ wallMs: 3300 }),
      run({ wallMs: 9999, excluded: 'run is waiting' }),
      run({ workers: 3, wallMs: 1500 }),
    ]);
    expect(one).toMatchObject({
      included: 2,
      excluded: 1,
      wallMs: { median: 3150, min: 3000, max: 3300 },
      wallRatioToOneWorker: 1,
    });
    expect(three?.wallRatioToOneWorker).toBeCloseTo(2.1);
  });

  it('reports a slowdown as a slowdown', () => {
    const [, two] = summarize([run({ wallMs: 1000 }), run({ workers: 2, wallMs: 2000 })]);
    expect(two?.wallRatioToOneWorker).toBe(0.5);
  });

  it('has no numbers for a group without valid runs', () => {
    const [only] = summarize([run({ excluded: 'x' })]);
    expect(only).toMatchObject({ included: 0, wallMs: null, wallRatioToOneWorker: null });
  });

  it('gives no ratio when the 1-worker baseline is missing', () => {
    const groups = summarize([
      run({ excluded: 'run is waiting' }),
      run({ workers: 2, wallMs: 1000 }),
      run({ workers: 3, wallMs: 800 }),
    ]);
    expect(groups.map((g) => g.wallRatioToOneWorker)).toEqual([null, null, null]);
  });
});
