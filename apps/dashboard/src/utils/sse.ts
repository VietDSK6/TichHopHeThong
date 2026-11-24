import { accessToken } from './auth';

export interface SseMessage {
	event: string;
	data: string;
	id: string | null;
}

/** Split a growing buffer into complete messages and the rest. Comments are ignored. */
export function parseSse(buffer: string): { messages: SseMessage[]; rest: string } {
	const blocks = buffer.split('\n\n');
	const rest = blocks.pop() ?? '';
	const messages: SseMessage[] = [];
	for (const block of blocks) {
		let event = 'message';
		let id: string | null = null;
		const data: string[] = [];
		for (const line of block.split('\n')) {
			if (line.startsWith('event: ')) event = line.slice(7);
			else if (line.startsWith('data: ')) data.push(line.slice(6));
			else if (line.startsWith('id: ')) id = line.slice(4);
		}
		if (data.length > 0) messages.push({ event, data: data.join('\n'), id });
	}
	return { messages, rest };
}

/**
 * Server-sent events with an access token: EventSource cannot send an Authorization header.
 * Reconnects by itself from the last ID it saw, with a fresh token each time.
 */
export function openStream(
	url: string,
	cursor: number,
	onMessage: (message: SseMessage) => void,
): { close: () => void } {
	const abort = new AbortController();
	let lastId = cursor;

	const connect = async () => {
		const token = await accessToken();
		const response = await fetch(url, {
			signal: abort.signal,
			headers: { 'last-event-id': String(lastId), ...(token ? { authorization: `Bearer ${token}` } : {}) },
		});
		if (!response.ok || !response.body) throw new Error(`stream: ${response.status}`);
		const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
		let buffer = '';
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			const { messages, rest } = parseSse(buffer + value);
			buffer = rest;
			for (const message of messages) {
				if (message.id !== null) lastId = Math.max(lastId, Number(message.id));
				onMessage(message);
			}
		}
	};

	const run = async () => {
		while (!abort.signal.aborted) {
			try {
				await connect();
			} catch {
				// Closed by us, token expired or network gone: the stale marker covers the gap.
			}
			if (!abort.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 1_000));
		}
	};
	void run();
	return { close: () => abort.abort() };
}
