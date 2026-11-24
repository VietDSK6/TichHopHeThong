import { describe, expect, it } from 'vitest';
import { safeReturnTo } from '../src/utils/auth.ts';

describe('safeReturnTo', () => {
	it('returns to a page of this site', () => {
		expect(safeReturnTo('/portal/student?x=1')).toBe('/portal/student?x=1');
	});

	it.each([
		'https://evil.example',
		'//evil.example',
		'/\\evil.example',
		'javascript:alert(1)',
		'/auth/callback?code=x',
		42,
		undefined,
	])('never leaves for %j', (value) => {
		expect(safeReturnTo(value)).toBe('/');
	});
});
