import { STALE_AFTER_MS } from '@/services/base/constant';
import { getRun, streamUrl } from '@/services/Run';
import { openStream } from '@/utils/sse';
import { firstCursor, isStale, mergeLogs } from '@/utils/stream';
import { useEffect, useState } from 'react';

const FLUSH_MS = 250;

export interface RunStream {
	summary?: Run.ISummary;
	metrics?: Lab.ITopology;
	services?: Lab.IService[];
	logs: Run.ILog[];
	stale: boolean;
}

const EMPTY: RunStream = { logs: [], stale: false };

/**
 * Live view of one run: a REST snapshot first, then server-sent events. The connection closes
 * while the tab is hidden and resumes from the last log, so background tabs cost nothing and do
 * not use up the browser's connections to this host.
 */
export function useRunStream(runId: string | undefined): RunStream {
	const [state, setState] = useState<RunStream>(EMPTY);

	useEffect(() => {
		setState(EMPTY);
		if (!runId) return undefined;
		let active = true;
		let source: { close: () => void } | undefined;
		let cursor = 0;
		let lastMessageAt: number | null = Date.now();
		let pending: Run.ILog[] = [];

		const snapshot = async () => {
			const summary = await getRun(runId);
			if (!active) return undefined;
			lastMessageAt = Date.now();
			setState((old) => ({ ...old, summary }));
			return summary;
		};

		const close = () => {
			source?.close();
			source = undefined;
		};

		const open = () => {
			close();
			source = openStream(streamUrl(runId), cursor, ({ event, data }) => {
				if (!active) return;
				lastMessageAt = Date.now();
				if (event === 'log') {
					const log = JSON.parse(data) as Run.ILog;
					cursor = Math.max(cursor, log.seq);
					pending.push(log);
				} else if (event === 'summary') {
					const summary = JSON.parse(data) as Run.ISummary;
					setState((old) => ({ ...old, summary }));
				} else if (event === 'metrics') {
					const metrics = JSON.parse(data) as Lab.ITopology;
					setState((old) => ({ ...old, metrics }));
				} else if (event === 'service_status') {
					const services = JSON.parse(data) as Lab.IService[];
					setState((old) => ({ ...old, services }));
				}
				// Anything else, such as ping, only proves that the stream is alive.
			});
		};

		const begin = async () => {
			const summary = await snapshot().catch(() => undefined);
			if (!active) return;
			if (summary && cursor === 0) cursor = firstCursor(summary.lastLogSeq);
			if (document.visibilityState === 'visible') open();
		};

		const onVisibility = () => {
			if (document.visibilityState === 'hidden') close();
			else void begin();
		};

		const flush = window.setInterval(() => {
			const incoming = pending;
			pending = [];
			const stale = isStale(lastMessageAt, Date.now(), STALE_AFTER_MS);
			setState((old) =>
				incoming.length === 0 && old.stale === stale ? old : { ...old, stale, logs: mergeLogs(old.logs, incoming) },
			);
		}, FLUSH_MS);

		document.addEventListener('visibilitychange', onVisibility);
		void begin();
		return () => {
			active = false;
			close();
			window.clearInterval(flush);
			document.removeEventListener('visibilitychange', onVisibility);
		};
	}, [runId]);

	return state;
}
