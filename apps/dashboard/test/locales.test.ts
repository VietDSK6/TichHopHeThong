import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(import.meta.dirname, '../src');
const keysOf = (locale: string): string[] =>
	readdirSync(join(src, 'locales', locale)).flatMap((file) =>
		[...readFileSync(join(src, 'locales', locale, file), 'utf8').matchAll(/^\t'([^']+)':/gm)].map((m) => m[1] ?? ''),
	);

describe('locales', () => {
	it('define the same keys in Vietnamese and English', () => {
		const vi = keysOf('vi-VN');
		expect(new Set(vi).size).toBe(vi.length);
		expect(vi.sort()).toEqual(keysOf('en-US').sort());
	});
});
