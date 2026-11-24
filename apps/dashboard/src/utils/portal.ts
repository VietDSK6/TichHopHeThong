export type TStep = 'done' | 'queued' | 'processing' | 'unavailable';

interface EnrollmentLike {
	eventId: string;
	delivery: 'confirmed' | 'queued';
}
type PartLike = { available: true; data: { eventId: string }[] } | { available: false };

/**
 * State of one application for one enrollment. "Unavailable" (the owner did not answer) is not
 * the same as "processing" (it answered and does not have it yet).
 */
export function stepOf(enrollment: EnrollmentLike, part: PartLike): TStep {
	if (!part.available) return 'unavailable';
	if (part.data.some((item) => item.eventId === enrollment.eventId)) return 'done';
	return enrollment.delivery === 'queued' ? 'queued' : 'processing';
}

/** Anything still on its way is worth polling faster. */
export const hasPending = (steps: readonly TStep[]): boolean => steps.some((step) => step !== 'done');

export const formatVnd = (value: number | null | undefined): string =>
	value === null || value === undefined ? '–' : `${value.toLocaleString('vi-VN')} ₫`;

/** For people, not for tracing: minutes are enough. The lab pages keep milliseconds. */
export const formatMoment = (value: string): string => {
	const date = new Date(value);
	const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
	return `${time} ${date.toLocaleDateString('en-GB')}`;
};
