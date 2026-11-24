import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/auth', () => ({ accessToken: () => Promise.resolve(undefined) }));
const { parseSse } = await import('../src/utils/sse.ts');

describe('parseSse', () => {
	it('keeps an incomplete message for the next chunk', () => {
		const first = parseSse('id: 7\nevent: log\ndata: {"a":1}\n\nevent: pi');
		expect(first.messages).toEqual([{ event: 'log', data: '{"a":1}', id: '7' }]);
		expect(parseSse(first.rest + 'ng\ndata: {}\n\n').messages).toEqual([{ event: 'ping', data: '{}', id: null }]);
	});

	it('ignores comments and the retry hint', () => {
		expect(parseSse('retry: 1000\n\n: hello\n\n').messages).toEqual([]);
	});
});
