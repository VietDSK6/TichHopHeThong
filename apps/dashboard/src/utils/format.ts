/** Local time with its UTC offset, so a timestamp on a projector is never ambiguous. */
export function formatTime(value: string | null | undefined): string {
	if (!value) return '–';
	const date = new Date(value);
	const time = date.toLocaleTimeString('en-GB', { hour12: false });
	const ms = String(date.getMilliseconds()).padStart(3, '0');
	const offset = -date.getTimezoneOffset() / 60;
	return `${time}.${ms} (UTC${offset >= 0 ? '+' : ''}${offset})`;
}

export const formatDateTime = (value: string | null | undefined): string =>
	value ? `${new Date(value).toLocaleDateString('en-GB')} ${formatTime(value)}` : '–';

/** Unknown is a dash, never 0. */
export const formatCount = (value: number | null | undefined): string =>
	value === null || value === undefined ? '–' : value.toLocaleString('en-US');

export const formatMs = (value: number | null | undefined): string =>
	value === null || value === undefined ? '–' : value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${value} ms`;

export const shortId = (id: string): string => id.slice(0, 8);
