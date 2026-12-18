/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { sortChannelsByOrder } from '@/utility/channel.js';

describe('sortChannelsByOrder', () => {
	const channels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

	test('並び順のとおりに並べる', () => {
		expect(sortChannelsByOrder(channels, ['c', 'a', 'd', 'b']).map(c => c.id)).toEqual(['c', 'a', 'd', 'b']);
	});

	test('並び順にないチャンネルは、元の順のまま後ろに付ける', () => {
		expect(sortChannelsByOrder(channels, ['d', 'b']).map(c => c.id)).toEqual(['d', 'b', 'a', 'c']);
	});

	test('お気に入りから外したチャンネルの ID が並び順に残っていても無視する', () => {
		expect(sortChannelsByOrder(channels, ['x', 'c']).map(c => c.id)).toEqual(['c', 'a', 'b', 'd']);
	});
});
