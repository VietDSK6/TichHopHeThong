import { describe, expect, it } from 'vitest';
import { formatCount, formatMs } from '../src/utils/format.ts';
import { firstCursor, isStale, mergeLogs } from '../src/utils/stream.ts';

const log = (seq: number) => ({ seq });
const seqs = (logs: { seq: number }[]) => logs.map((l) => l.seq);

describe('mergeLogs', () => {
	it('shows newest first and one row per seq after a replay', () => {
		const first = mergeLogs([], [log(1), log(2)]);
		expect(seqs(mergeLogs(first, [log(2), log(3)]))).toEqual([3, 2, 1]);
	});

	it('is bounded and drops the oldest', () => {
		expect(seqs(mergeLogs([], [1, 2, 3, 4].map(log), 2))).toEqual([4, 3]);
	});

	it('keeps the same array when nothing arrived, so nothing re-renders', () => {
		const logs = [log(1)];
		expect(mergeLogs(logs, [])).toBe(logs);
	});
});

describe('live state', () => {
	it('starts near the end of a long run', () => {
		expect(firstCursor(12_000, 300)).toBe(11_700);
		expect(firstCursor(10, 300)).toBe(0);
	});

	it('is stale when nothing ever arrived or the silence is too long', () => {
		expect(isStale(null, 1_000, 5_000)).toBe(true);
		expect(isStale(1_000, 5_000, 5_000)).toBe(false);
		expect(isStale(1_000, 6_001, 5_000)).toBe(true);
	});
});

describe('format', () => {
	it('never shows an unknown number as zero', () => {
		expect(formatCount(null)).toBe('–');
		expect(formatCount(0)).toBe('0');
		expect(formatMs(null)).toBe('–');
		expect(formatMs(1500)).toBe('1.50 s');
	});
});
