/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@/utility/idb-proxy.js', () => ({
	get: vi.fn(async () => undefined),
	set: vi.fn(async () => {}),
}));

vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: vi.fn(),
	misskeyApiGet: vi.fn(),
}));

const { misskeyApi, misskeyApiGet } = await import('@/utility/misskey-api.js');
const { fetchCustomEmojis } = await import('@/custom-emojis.js');

describe('fetchCustomEmojis', () => {
	beforeEach(() => {
		vi.mocked(misskeyApi).mockReset();
		vi.mocked(misskeyApiGet).mockReset();
		vi.mocked(misskeyApiGet).mockResolvedValue({ emojis: [] });
		vi.mocked(misskeyApi).mockImplementation(async (endpoint: string) => {
			if (endpoint === 'emojis') return { emojis: [] };
			throw new Error(`unexpected endpoint: ${endpoint}`);
		});
	});

	test('emojis/stats の値をキャッシュキーにして GET で取る', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 3, lastUpdatedAt: '2026-11-01T00:00:00.000Z' });
		await fetchCustomEmojis();
		expect(misskeyApiGet).toHaveBeenCalledWith('emojis', {}, { cacheKey: '3-2026-11-01T00:00:00.000Z' });
		expect(misskeyApi).toHaveBeenCalledTimes(1); // emojis/stats だけ
	});

	test('絵文字が 1 つもなくても (lastUpdatedAt が null) 取れる', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 0, lastUpdatedAt: null });
		await fetchCustomEmojis();
		expect(misskeyApiGet).toHaveBeenCalledWith('emojis', {}, { cacheKey: '0-' });
	});

	test('強制再取得では POST で取る', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 3, lastUpdatedAt: '2026-11-01T00:00:00.000Z' });
		await fetchCustomEmojis(true);
		expect(misskeyApi).toHaveBeenCalledWith('emojis');
		expect(misskeyApiGet).not.toHaveBeenCalled();
	});
});
