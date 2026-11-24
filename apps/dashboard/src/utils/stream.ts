/** Upper bound of log rows kept in the page; the full history stays in the API and export. */
export const MAX_LOGS = 300;

/** Newest first, one row per seq (a replay after reconnect may repeat some), bounded. */
export function mergeLogs<T extends { seq: number }>(current: T[], incoming: T[], max = MAX_LOGS): T[] {
	if (incoming.length === 0) return current;
	const bySeq = new Map<number, T>();
	for (const log of [...current, ...incoming]) bySeq.set(log.seq, log);
	return [...bySeq.values()].sort((a, b) => b.seq - a.seq).slice(0, max);
}

/** Where to start the stream so that a finished run does not replay thousands of rows. */
export const firstCursor = (lastLogSeq: number, max = MAX_LOGS): number => Math.max(0, lastLogSeq - max);

export const isStale = (lastMessageAt: number | null, now: number, limitMs: number): boolean =>
	lastMessageAt === null || now - lastMessageAt > limitMs;
