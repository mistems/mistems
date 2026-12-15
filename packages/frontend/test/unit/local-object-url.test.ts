/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { isLocalObjectUrl } from '@/utility/local-object-url.js';

describe('isLocalObjectUrl', () => {
	test('URL.createObjectURL の blob: の URL を手元のものとみなす', () => {
		expect(isLocalObjectUrl('blob:https://example.com/3f2a1b4c-0000-4000-8000-000000000000')).toBe(true);
	});

	test('data: の URL を手元のものとみなす', () => {
		expect(isLocalObjectUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
	});

	test('サーバーの画像の URL は手元のものとみなさない', () => {
		expect(isLocalObjectUrl('https://example.com/files/emoji.png')).toBe(false);
		expect(isLocalObjectUrl('/proxy/emoji.webp?url=https%3A%2F%2Fexample.com%2Femoji.png')).toBe(false);
	});

	test('途中に blob: を含むだけの URL は手元のものとみなさない', () => {
		expect(isLocalObjectUrl('https://example.com/?u=blob:abc')).toBe(false);
	});
});
