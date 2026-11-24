/** What must match for two runs to be the same experiment. */
export interface ComparableConfig {
	lab: string;
	count: number;
	delayMs: number;
	destinations: string[];
	/** Consumers that were consuming when the run started; null when that was not recorded. */
	consumers: string[] | null;
	prefetch: number[] | null;
}

interface RunLike {
	lab: string;
	state: string;
	config: {
		count: number;
		delayMs: number;
		residualAtStart?: boolean;
		services?: Record<string, { state?: string; prefetch?: number } | null>;
	};
	expectedDestinations: string[];
	telemetryIncomplete: boolean;
}

export function configOf(run: RunLike): ComparableConfig {
	const services = run.config.services;
	const consuming = services && Object.entries(services).filter(([, service]) => service?.state === 'consuming');
	return {
		lab: run.lab,
		count: run.config.count,
		delayMs: run.config.delayMs,
		destinations: [...run.expectedDestinations].sort(),
		consumers: consuming ? consuming.map(([id]) => id).sort() : null,
		prefetch: consuming ? [...new Set(consuming.map(([, service]) => service?.prefetch ?? 0))].sort() : null,
	};
}

/** Names of the settings that differ. Empty means the same configuration. */
export function configDifferences(a: ComparableConfig, b: ComparableConfig): (keyof ComparableConfig)[] {
	return (Object.keys(a) as (keyof ComparableConfig)[]).filter(
		(key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]),
	);
}

/** Reasons why a run's timings must not be used for a speed comparison. */
export function timingProblems(run: RunLike): ('incomplete' | 'residual' | 'telemetry')[] {
	const problems: ('incomplete' | 'residual' | 'telemetry')[] = [];
	if (run.state !== 'completed') problems.push('incomplete');
	if (run.config.residualAtStart) problems.push('residual');
	if (run.telemetryIncomplete) problems.push('telemetry');
	return problems;
}

/** Labs produce different numbers of outcomes per event, so their speeds are not comparable. */
export const speedComparable = (a: RunLike, b: RunLike): boolean =>
	a.lab === b.lab && timingProblems(a).length === 0 && timingProblems(b).length === 0;
