/** Pure summary rules of the benchmark. Nothing here assumes a speedup. */

export interface BenchmarkRun {
  runId: string;
  workers: number;
  repetition: number;
  state: string;
  /** Why this run is left out of the statistics; null when it counts. */
  excluded: string | null;
  confirmed: number;
  outcomes: number;
  attempts: number;
  duplicates: number;
  wallMs: number | null;
  firstConfirmToLastCommitMs: number | null;
  throughputPerSecond: number | null;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  distribution: Record<string, number>;
}

export interface GroupSummary {
  workers: number;
  included: number;
  excluded: number;
  wallMs: { median: number; min: number; max: number } | null;
  throughputPerSecond: { median: number; min: number; max: number } | null;
  /** Observed: median wall time of the 1-worker group / this group. Null without that baseline. */
  wallRatioToOneWorker: number | null;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

const spread = (values: number[]): GroupSummary['wallMs'] => {
  const middle = median(values);
  if (middle === null) return null;
  return { median: middle, min: Math.min(...values), max: Math.max(...values) };
};

const numbers = (values: (number | null)[]): number[] => values.filter((v) => v !== null);

/** Decide whether a finished run may be used for timing, and say why not. */
export function exclusionReason(
  run: Omit<BenchmarkRun, 'excluded'>,
  count: number,
  activeWorkers: readonly string[],
  residualAtStart: boolean,
): string | null {
  if (run.state !== 'completed') return `run is ${run.state}`;
  if (run.confirmed !== count || run.outcomes !== count) return 'incomplete outcomes';
  if (run.wallMs === null) return 'no timing recorded';
  if (residualAtStart) return 'queue was not empty at start';
  const foreign = Object.keys(run.distribution).filter((w) => !activeWorkers.includes(w));
  if (foreign.length > 0) return `paused worker took part: ${foreign.join(', ')}`;
  return null;
}

export function summarize(runs: readonly BenchmarkRun[]): GroupSummary[] {
  const groups = [...new Set(runs.map((run) => run.workers))].sort((a, b) => a - b);
  const baseline = median(
    numbers(
      runs.filter((run) => run.workers === 1 && run.excluded === null).map((run) => run.wallMs),
    ),
  );
  return groups.map((workers) => {
    const all = runs.filter((run) => run.workers === workers);
    const used = all.filter((run) => run.excluded === null);
    const wallMs = spread(numbers(used.map((run) => run.wallMs)));
    return {
      workers,
      included: used.length,
      excluded: all.length - used.length,
      wallMs,
      throughputPerSecond: spread(numbers(used.map((run) => run.throughputPerSecond))),
      wallRatioToOneWorker: baseline !== null && wallMs ? baseline / wallMs.median : null,
    };
  });
}
