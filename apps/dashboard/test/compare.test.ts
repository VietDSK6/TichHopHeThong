import { describe, expect, it } from 'vitest';
import { configDifferences, configOf, speedComparable, timingProblems } from '../src/utils/compare.ts';

const run = (change: object = {}, config: object = {}) => ({
	lab: 'mq',
	state: 'completed',
	expectedDestinations: ['finance'],
	telemetryIncomplete: false,
	config: {
		count: 100,
		delayMs: 300,
		services: {
			w2: { state: 'consuming', prefetch: 1 },
			w1: { state: 'consuming', prefetch: 1 },
			w3: { state: 'paused', prefetch: 1 },
			lms: null,
		},
		...config,
	},
	...change,
});
const differences = (a: ReturnType<typeof run>, b: ReturnType<typeof run>) =>
	configDifferences(configOf(a), configOf(b));

describe('configuration', () => {
	it('counts only consumers that were consuming, whatever their order', () => {
		expect(configOf(run())).toMatchObject({ consumers: ['w1', 'w2'], prefetch: [1] });
		expect(
			differences(
				run(),
				run({}, { services: { w1: { state: 'consuming', prefetch: 1 }, w2: { state: 'consuming', prefetch: 1 } } }),
			),
		).toEqual([]);
	});

	it('names every difference', () => {
		expect(
			differences(run(), run({ lab: 'pubsub', expectedDestinations: ['a', 'b'] }, { count: 10, delayMs: 0 })),
		).toEqual(['lab', 'count', 'delayMs', 'destinations']);
		expect(differences(run(), run({}, { services: { w1: { state: 'consuming', prefetch: 5 } } }))).toEqual([
			'consumers',
			'prefetch',
		]);
	});

	it('does not invent consumers that were not recorded', () => {
		expect(configOf(run({}, { services: undefined })).consumers).toBeNull();
	});
});

describe('speed comparison', () => {
	it('accepts two complete runs of one lab, even with different worker counts', () => {
		expect(speedComparable(run(), run({}, { services: {} }))).toBe(true);
	});

	it('refuses different labs and unusable timings', () => {
		expect(speedComparable(run(), run({ lab: 'pubsub' }))).toBe(false);
		expect(timingProblems(run({ state: 'waiting' }))).toEqual(['incomplete']);
		expect(timingProblems(run({ telemetryIncomplete: true }, { residualAtStart: true }))).toEqual([
			'residual',
			'telemetry',
		]);
		expect(speedComparable(run(), run({ state: 'partial_failed' }))).toBe(false);
	});
});
