/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	enabled: true,
	server: {} as Record<string, unknown>,
	select: { canceled: false, result: 'remote' as 'remote' | 'local' | null },
	online: true,
}));

vi.mock('@/store.js', () => ({
	store: {
		s: { get enableAiscriptStorageSync() { return mocks.enabled; } },
		set: vi.fn((key: string, value: boolean) => { if (key === 'enableAiscriptStorageSync') mocks.enabled = value; }),
	},
}));

vi.mock('@/os.js', () => ({
	select: vi.fn(async () => mocks.select),
	toast: vi.fn(),
}));

vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: vi.fn(async (endpoint: string, params: { key?: string; value?: unknown }) => {
		if (!mocks.online) throw new Error('offline');
		if (endpoint === 'i/registry/get-all') return { ...mocks.server };
		if (endpoint === 'i/registry/get') {
			if (!(params.key! in mocks.server)) throw new Error('NO_SUCH_KEY');
			return mocks.server[params.key!];
		}
		if (endpoint === 'i/registry/set') { mocks.server[params.key!] = params.value; return; }
		if (endpoint === 'i/registry/remove') { delete mocks.server[params.key!]; return; }
		throw new Error(`unexpected endpoint: ${endpoint}`);
	}),
}));

const { misskeyApi } = await import('@/utility/misskey-api.js');
const os = await import('@/os.js');
const storage = await import('@/utility/aiscript-storage.js');
const sync = await import('@/utility/aiscript-storage-sync.js');

function createStorage(): Storage {
	const map = new Map<string, string>();
	return {
		get length() { return map.size; },
		key: (i: number) => [...map.keys()][i] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => { map.set(key, String(value)); },
		removeItem: (key: string) => { map.delete(key); },
		clear: () => { map.clear(); },
	};
}

const setCalls = () => vi.mocked(misskeyApi).mock.calls.filter(c => c[0] === 'i/registry/set');

describe('AiScript のセーブデータの同期', () => {
	const original = globalThis.localStorage;

	beforeEach(async () => {
		vi.stubGlobal('localStorage', createStorage());
		vi.useFakeTimers();
		mocks.enabled = true;
		mocks.server = {};
		mocks.select = { canceled: false, result: 'remote' };
		mocks.online = true;
		await sync.flushAiscriptStoragePushes();
		vi.mocked(misskeyApi).mockClear();
		vi.mocked(os.select).mockClear();
		vi.mocked(os.toast).mockClear();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.stubGlobal('localStorage', original);
	});

	test('保存から 1 分後に、その領域を 1 回だけ送る (続けて保存してもまとめる)', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		vi.advanceTimersByTime(30 * 1000);
		localStorage.setItem('aiscript:flash:f1:score', '2');
		sync.onAiscriptStorageChanged('flash:f1');
		await vi.advanceTimersByTimeAsync(30 * 1000 - 1);
		assert.strictEqual(setCalls().length, 0);

		await vi.advanceTimersByTimeAsync(1);
		assert.strictEqual(setCalls().length, 1);
		assert.deepStrictEqual(mocks.server['flash:f1'], {
			data: { 'aiscript:flash:f1:score': '2' },
			modifiedAt: storage.getGroupModifiedAt('flash:f1'),
		});
	});

	test('オフなら送る予定を入れない', async () => {
		mocks.enabled = false;
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
		assert.strictEqual(setCalls().length, 0);
		// 時刻は記録しておく (あとでオンにしたときに新しさを比べるため)
		assert.isAbove(storage.getGroupModifiedAt('flash:f1'), 0);
	});

	test('ページが見えなくなったら、1 分待たずに送る', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		await sync.flushAiscriptStoragePushes();
		assert.strictEqual(setCalls().length, 1);
		await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
		assert.strictEqual(setCalls().length, 1);
	});

	test('消した領域も時刻ごと送り、取りに行くと端末からも消える', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		storage.setGroupModifiedAt('flash:f1', 100);
		mocks.server['flash:f1'] = { data: {}, modifiedAt: 200 };

		await sync.pullAiscriptStorageGroup('flash:f1');
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), {});
		assert.strictEqual(storage.getGroupModifiedAt('flash:f1'), 200);
	});

	test('サーバーが新しければ、端末の領域をサーバーの中身で置き換える', async () => {
		localStorage.setItem('aiscript:flash:f1:old', '1');
		storage.setGroupModifiedAt('flash:f1', 100);
		mocks.server['flash:f1'] = { data: { 'aiscript:flash:f1:score': '9' }, modifiedAt: 200 };

		await sync.pullAiscriptStorageGroup('flash:f1');
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '9' });
	});

	test('サーバーが古ければ端末を残し、送る予定にする', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '5');
		storage.setGroupModifiedAt('flash:f1', 300);
		mocks.server['flash:f1'] = { data: { 'aiscript:flash:f1:score': '3' }, modifiedAt: 200 };

		await sync.pullAiscriptStorageGroup('flash:f1');
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '5' });
		await vi.advanceTimersByTimeAsync(60 * 1000);
		assert.deepStrictEqual((mocks.server['flash:f1'] as { data: unknown }).data, { 'aiscript:flash:f1:score': '5' });
	});

	test('取りに行けなくても (オフライン・サーバーにない) 端末のデータを変えない', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '5');
		mocks.online = false;
		await sync.pullAiscriptStorageGroup('flash:f1');
		mocks.online = true;
		await sync.pullAiscriptStorageGroup('flash:f1');
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '5' });
	});

	test('サーバーの中身が壊れていたら、端末のデータを変えない', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '5');
		mocks.server['flash:f1'] = 'broken';
		await sync.pullAiscriptStorageGroup('flash:f1');
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '5' });
	});

	test('起動時は全件を読み、サーバーにない端末の領域は送る予定にする', async () => {
		localStorage.setItem('aiscript:flash:local:score', '1');
		storage.setGroupModifiedAt('flash:local', 50);
		mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };

		await sync.pullAllAiscriptStorage();
		assert.deepStrictEqual(storage.collectGroup('flash:remote'), { 'aiscript:flash:remote:score': '2' });
		await vi.advanceTimersByTimeAsync(60 * 1000);
		assert.deepStrictEqual((mocks.server['flash:local'] as { data: unknown }).data, { 'aiscript:flash:local:score': '1' });
	});

	test('大きすぎる領域は送らず、1 回だけ知らせる', async () => {
		localStorage.setItem('aiscript:flash:f1:big', '"' + 'あ'.repeat(400 * 1000) + '"');
		sync.onAiscriptStorageChanged('flash:f1');
		sync.onAiscriptStorageChanged('flash:f1');
		await sync.flushAiscriptStoragePushes();
		sync.onAiscriptStorageChanged('flash:f1');
		await sync.flushAiscriptStoragePushes();
		assert.strictEqual(setCalls().length, 0);
		assert.strictEqual(vi.mocked(os.toast).mock.calls.length, 1);
	});

	describe('オンにするとき', () => {
		beforeEach(() => {
			mocks.enabled = false;
		});

		test('サーバーが空なら、聞かずに端末の全領域を送ってオンにする', async () => {
			localStorage.setItem('aiscript:flash:f1:score', '1');
			assert.isTrue(await sync.enableAiscriptStorageSync());
			assert.strictEqual(vi.mocked(os.select).mock.calls.length, 0);
			assert.isTrue(mocks.enabled);
			const sent = mocks.server['flash:f1'] as { data: unknown; modifiedAt: number };
			assert.deepStrictEqual(sent.data, { 'aiscript:flash:f1:score': '1' });
			// 時刻のなかった (同期の前に保存した) 領域は、今の時刻で送る
			assert.isAbove(sent.modifiedAt, 0);
		});

		test('サーバーで上書きを選ぶと、端末のセーブデータをサーバーの内容で置き換える', async () => {
			localStorage.setItem('aiscript:flash:local:score', '1');
			mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };
			mocks.select = { canceled: false, result: 'remote' };

			assert.isTrue(await sync.enableAiscriptStorageSync());
			assert.deepStrictEqual(storage.collectAiscriptStorage(), { 'aiscript:flash:remote:score': '2' });
			assert.strictEqual(storage.getGroupModifiedAt('flash:remote'), 100);
			assert.isTrue(mocks.enabled);
		});

		test('デバイスで上書きを選ぶと、サーバーをこの端末の内容で置き換える', async () => {
			localStorage.setItem('aiscript:flash:local:score', '1');
			mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };
			mocks.select = { canceled: false, result: 'local' };

			assert.isTrue(await sync.enableAiscriptStorageSync());
			assert.deepStrictEqual(Object.keys(mocks.server), ['flash:local']);
			assert.deepStrictEqual(storage.collectAiscriptStorage(), { 'aiscript:flash:local:score': '1' });
			assert.isTrue(mocks.enabled);
		});

		test('キャンセルなら何も変えない', async () => {
			localStorage.setItem('aiscript:flash:local:score', '1');
			mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };
			mocks.select = { canceled: true, result: null };

			assert.isFalse(await sync.enableAiscriptStorageSync());
			assert.deepStrictEqual(storage.collectAiscriptStorage(), { 'aiscript:flash:local:score': '1' });
			assert.deepStrictEqual(Object.keys(mocks.server), ['flash:remote']);
			assert.isFalse(mocks.enabled);
		});
	});

	test('オフにしても、サーバーのデータは消さない', () => {
		mocks.server['flash:f1'] = { data: {}, modifiedAt: 1 };
		sync.disableAiscriptStorageSync();
		assert.isFalse(mocks.enabled);
		assert.deepStrictEqual(Object.keys(mocks.server), ['flash:f1']);
	});
});
