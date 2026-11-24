import { describe, expect, it } from 'vitest';
import { formatVnd, hasPending, stepOf } from '../src/utils/portal.ts';

const enrollment = (delivery: 'confirmed' | 'queued') => ({ eventId: 'e1', delivery });
const part = (...ids: string[]) => ({ available: true as const, data: ids.map((eventId) => ({ eventId })) });

describe('stepOf', () => {
	it('tells done, queued, processing and unavailable apart', () => {
		expect(stepOf(enrollment('confirmed'), part('e1'))).toBe('done');
		expect(stepOf(enrollment('confirmed'), part('e2'))).toBe('processing');
		expect(stepOf(enrollment('queued'), part())).toBe('queued');
		expect(stepOf(enrollment('confirmed'), { available: false })).toBe('unavailable');
	});

	it('is done as soon as the application has the record, even while the confirm is missing', () => {
		expect(stepOf(enrollment('queued'), part('e1'))).toBe('done');
	});
});

describe('portal format', () => {
	it('never shows an unknown amount as zero', () => {
		expect(formatVnd(null)).toBe('–');
		expect(formatVnd(0)).toMatch(/^0/);
		expect(formatVnd(1_500_000)).toContain('1.500.000');
	});

	it('polls faster only while something is on its way', () => {
		expect(hasPending(['done', 'done'])).toBe(false);
		expect(hasPending(['done', 'processing'])).toBe(true);
	});
});
