/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	syncUserId: 'me' as string | null,
	me: { id: 'me' } as { id: string } | null,
	server: {} as Record<string, unknown>,
	select: { canceled: false, result: 'remote' as 'remote' | 'local' | null },
	online: true,
	hangGet: false,
}));

vi.mock('@/i.js', () => ({
	get $i() { return mocks.me; },
}));

vi.mock('@/store.js', () => ({
	store: {
		s: { get aiscriptStorageSyncUserId() { return mocks.syncUserId; } },
		set: vi.fn((key: string, value: string | null) => { if (key === 'aiscriptStorageSyncUserId') mocks.syncUserId = value; }),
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
			if (mocks.hangGet) return new Promise(() => { /* 返らない */ });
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
		mocks.syncUserId = 'me';
		mocks.me = { id: 'me' };
		mocks.server = {};
		mocks.select = { canceled: false, result: 'remote' };
		mocks.online = true;
		mocks.hangGet = false;
		await sync.flushAiscriptStoragePushes();
		// 起動時の読み込みを済ませた状態にする (起動時の保留はモジュールを読み直して確かめる)
		await sync.pullAllAiscriptStorage();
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

	test('オフなら送る予定を入れない (時刻は記録しておく)', async () => {
		mocks.syncUserId = null;
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
		assert.strictEqual(setCalls().length, 0);
		assert.isAbove(storage.getGroupModifiedAt('flash:f1'), 0);
	});

	test('同期をオンにしたのと別のアカウントでは、送らず、取りに行かない', async () => {
		mocks.syncUserId = 'other';
		mocks.server['flash:f1'] = { data: { 'aiscript:flash:f1:score': '9' }, modifiedAt: Date.now() + 1000 };
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		await sync.pullAiscriptStorageGroup('flash:f1');
		await sync.pullAllAiscriptStorage();
		await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
		assert.strictEqual(setCalls().length, 0);
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '1' });
	});

	test('オフにしたあとは、予定に入っていた分も送らない (別のタブでオフにしたとき)', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		mocks.syncUserId = null;
		await vi.advanceTimersByTimeAsync(60 * 1000);
		assert.strictEqual(setCalls().length, 0);
	});

	test('ページが見えなくなったら、1 分待たずに送る', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		await sync.flushAiscriptStoragePushes();
		assert.strictEqual(setCalls().length, 1);
		await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
		assert.strictEqual(setCalls().length, 1);
	});

	test('送る直前にサーバーのほうが新しくなっていたら、送らずにサーバーの中身を取り込む', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		sync.onAiscriptStorageChanged('flash:f1');
		// 送る前に、ほかの端末がもっと新しいデータを送った
		mocks.server['flash:f1'] = { data: { 'aiscript:flash:f1:score': '7' }, modifiedAt: storage.getGroupModifiedAt('flash:f1') + 1000 };

		await vi.advanceTimersByTimeAsync(60 * 1000);
		assert.strictEqual(setCalls().length, 0);
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '7' });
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

	test('サーバーが応答しなくても、3 秒で打ち切って端末のデータのまま進む', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '5');
		mocks.hangGet = true;
		let done = false;
		const promise = sync.pullAiscriptStorageGroup('flash:f1').then(() => { done = true; });
		await vi.advanceTimersByTimeAsync(2999);
		assert.isFalse(done);
		await vi.advanceTimersByTimeAsync(1);
		await promise;
		assert.isTrue(done);
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '5' });
	});

	test('サーバーの中身が壊れていたら (形・時刻・領域の名前)、端末のデータを変えない', async () => {
		localStorage.setItem('aiscript:flash:f1:score', '5');
		mocks.server['flash:f1'] = 'broken';
		await sync.pullAiscriptStorageGroup('flash:f1');
		mocks.server['flash:f1'] = { data: { 'aiscript:flash:f1:score': '9' }, modifiedAt: Number.POSITIVE_INFINITY };
		await sync.pullAiscriptStorageGroup('flash:f1');
		mocks.server['unknown:x'] = { data: {}, modifiedAt: 1 };
		await sync.pullAllAiscriptStorage();
		assert.deepStrictEqual(storage.collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '5' });
		assert.notInclude(storage.listLocalGroups(), 'unknown:x');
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

	describe('起動時の読み込みが終わる前の保存 (起動時に保存するプラグインなど)', () => {
		test('サーバーのほうに中身があれば、保存より読み込みを採り、同期前の値で上書きしない', async () => {
			vi.resetModules();
			const fresh = await import('@/utility/aiscript-storage-sync.js');
			const freshStorage = await import('@/utility/aiscript-storage.js');
			localStorage.setItem('aiscript:plugins:p1:count', '1');
			freshStorage.setGroupModifiedAt('plugins:p1', 100);
			mocks.server['plugins:p1'] = { data: { 'aiscript:plugins:p1:count': '50' }, modifiedAt: 200 };

			// プラグインが起動時に、同期前の値をもとに保存する
			localStorage.setItem('aiscript:plugins:p1:count', '2');
			fresh.onAiscriptStorageChanged('plugins:p1');
			await fresh.pullAllAiscriptStorage();
			await vi.advanceTimersByTimeAsync(60 * 1000);

			assert.deepStrictEqual(freshStorage.collectGroup('plugins:p1'), { 'aiscript:plugins:p1:count': '50' });
			assert.deepStrictEqual((mocks.server['plugins:p1'] as { data: unknown }).data, { 'aiscript:plugins:p1:count': '50' });
		});

		test('サーバーにその領域がなければ、読み込みのあとに時刻を付けて送る', async () => {
			vi.resetModules();
			const fresh = await import('@/utility/aiscript-storage-sync.js');
			const freshStorage = await import('@/utility/aiscript-storage.js');

			localStorage.setItem('aiscript:plugins:p1:count', '1');
			fresh.onAiscriptStorageChanged('plugins:p1');
			assert.strictEqual(freshStorage.getGroupModifiedAt('plugins:p1'), 0);
			await fresh.pullAllAiscriptStorage();
			assert.isAbove(freshStorage.getGroupModifiedAt('plugins:p1'), 0);
			await vi.advanceTimersByTimeAsync(60 * 1000);
			assert.deepStrictEqual((mocks.server['plugins:p1'] as { data: unknown }).data, { 'aiscript:plugins:p1:count': '1' });
		});
	});

	describe('オンにするとき', () => {
		beforeEach(() => {
			mocks.syncUserId = null;
		});

		test('サーバーが空なら、聞かずに端末の全領域を送り、このアカウントでオンにする', async () => {
			localStorage.setItem('aiscript:flash:f1:score', '1');
			assert.isTrue(await sync.enableAiscriptStorageSync());
			assert.strictEqual(vi.mocked(os.select).mock.calls.length, 0);
			assert.strictEqual(mocks.syncUserId, 'me');
			const sent = mocks.server['flash:f1'] as { data: unknown; modifiedAt: number };
			assert.deepStrictEqual(sent.data, { 'aiscript:flash:f1:score': '1' });
			assert.isAbove(sent.modifiedAt, 0);
		});

		test('サーバーで上書きを選ぶと、端末のセーブデータをサーバーの内容で置き換える', async () => {
			localStorage.setItem('aiscript:flash:local:score', '1');
			mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };
			mocks.select = { canceled: false, result: 'remote' };

			assert.isTrue(await sync.enableAiscriptStorageSync());
			assert.deepStrictEqual(storage.collectAiscriptStorage(), { 'aiscript:flash:remote:score': '2' });
			assert.strictEqual(storage.getGroupModifiedAt('flash:remote'), 100);
			assert.strictEqual(mocks.syncUserId, 'me');
		});

		test('デバイスで上書きを選ぶと、サーバーをこの端末の内容で置き換える', async () => {
			localStorage.setItem('aiscript:flash:local:score', '1');
			mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };
			mocks.select = { canceled: false, result: 'local' };

			assert.isTrue(await sync.enableAiscriptStorageSync());
			assert.deepStrictEqual(Object.keys(mocks.server), ['flash:local']);
			assert.deepStrictEqual(storage.collectAiscriptStorage(), { 'aiscript:flash:local:score': '1' });
			assert.strictEqual(mocks.syncUserId, 'me');
		});

		test('キャンセルなら何も変えない', async () => {
			localStorage.setItem('aiscript:flash:local:score', '1');
			mocks.server['flash:remote'] = { data: { 'aiscript:flash:remote:score': '2' }, modifiedAt: 100 };
			mocks.select = { canceled: true, result: null };

			assert.isFalse(await sync.enableAiscriptStorageSync());
			assert.deepStrictEqual(storage.collectAiscriptStorage(), { 'aiscript:flash:local:score': '1' });
			assert.deepStrictEqual(Object.keys(mocks.server), ['flash:remote']);
			assert.isNull(mocks.syncUserId);
		});
	});

	test('オフにしても、サーバーのデータは消さない', () => {
		mocks.server['flash:f1'] = { data: {}, modifiedAt: 1 };
		sync.disableAiscriptStorageSync();
		assert.isNull(mocks.syncUserId);
		assert.deepStrictEqual(Object.keys(mocks.server), ['flash:f1']);
	});

	test('同期しているアカウントか (設定の画面のスイッチの表示)', () => {
		assert.isTrue(sync.isAiscriptStorageSyncEnabled());
		mocks.syncUserId = 'other';
		assert.isFalse(sync.isAiscriptStorageSyncEnabled());
		mocks.me = null;
		mocks.syncUserId = null;
		assert.isFalse(sync.isAiscriptStorageSyncEnabled());
	});
});
