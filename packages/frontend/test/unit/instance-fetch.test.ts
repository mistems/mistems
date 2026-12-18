/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: vi.fn(async () => ({ name: 'post' })),
	misskeyApiGet: vi.fn(async () => ({ name: 'get' })),
}));

const { misskeyApi, misskeyApiGet } = await import('@/utility/misskey-api.js');
const { fetchInstance } = await import('@/instance.js');

describe('fetchInstance', () => {
	beforeEach(() => {
		vi.mocked(misskeyApi).mockClear();
		vi.mocked(misskeyApiGet).mockClear();
	});

	test('通常の取得は GET で取る', async () => {
		await fetchInstance(true, true);
		expect(misskeyApiGet).toHaveBeenCalledWith('meta', { detail: true });
		expect(misskeyApi).not.toHaveBeenCalled();
	});

	test('強制再取得 (管理画面の保存後など) は POST で取る', async () => {
		await fetchInstance(true);
		expect(misskeyApi).toHaveBeenCalledWith('meta', { detail: true });
		expect(misskeyApiGet).not.toHaveBeenCalled();
	});
});
