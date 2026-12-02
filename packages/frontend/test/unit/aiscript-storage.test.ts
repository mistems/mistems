/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';
import {
	AISCRIPT_STORAGE_FIELD,
	clearAllAiscriptStorage,
	collectAiscriptStorage,
	collectGroup,
	getGroupModifiedAt,
	groupOfKey,
	groupOfStorageKey,
	listLocalGroups,
	markGroupModified,
	replaceGroup,
	restoreAiscriptStorage,
	setGroupModifiedAt,
	splitAiscriptStorage,
	withAiscriptStorage,
} from '@/utility/aiscript-storage.js';

// テスト全体の localStorage のモック (test/setup.unit.ts) には length と key() がないので、ここでは本物と同じく列挙できるものに差し替える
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

describe('AiScript のセーブデータの領域', () => {
	const original = globalThis.localStorage;

	beforeEach(() => {
		vi.stubGlobal('localStorage', createStorage());
	});

	afterEach(() => {
		vi.stubGlobal('localStorage', original);
	});

	test('キーから領域を決める (キーに : が含まれても先頭の決まった部分だけで決まる)', () => {
		assert.strictEqual(groupOfKey('aiscript:flash:f1:score'), 'flash:f1');
		assert.strictEqual(groupOfKey('aiscript:flash:f1:a:b'), 'flash:f1');
		assert.strictEqual(groupOfKey('aiscript:plugins:p1:count'), 'plugins:p1');
		assert.strictEqual(groupOfKey('aiscript:widget:memo'), 'widget');
		assert.strictEqual(groupOfKey('aiscript:widget:a:b'), 'widget');
		assert.isNull(groupOfKey('aiscript:unknown:x'));
		assert.isNull(groupOfKey('preferences'));
	});

	test('storageKey から領域を決める', () => {
		assert.strictEqual(groupOfStorageKey('flash:f1'), 'flash:f1');
		assert.strictEqual(groupOfStorageKey('plugins:p1'), 'plugins:p1');
		assert.strictEqual(groupOfStorageKey('widget'), 'widget');
		assert.isNull(groupOfStorageKey('unknown'));
	});

	test('セーブデータを集める (全体と領域ごと)', () => {
		localStorage.setItem('aiscript:flash:f1:score', '10');
		localStorage.setItem('aiscript:flash:f2:score', '20');
		localStorage.setItem('aiscript:widget:memo', '"m"');
		localStorage.setItem('preferences', '{}');

		assert.deepStrictEqual(collectAiscriptStorage(), {
			'aiscript:flash:f1:score': '10',
			'aiscript:flash:f2:score': '20',
			'aiscript:widget:memo': '"m"',
		});
		assert.deepStrictEqual(collectGroup('flash:f1'), { 'aiscript:flash:f1:score': '10' });
	});

	test('領域を置き換える (領域の中の古いキーは消し、ほかの領域とほかの領域のキーは書かない)', () => {
		localStorage.setItem('aiscript:flash:f1:old', '1');
		localStorage.setItem('aiscript:flash:f2:keep', '2');

		replaceGroup('flash:f1', {
			'aiscript:flash:f1:new': '3',
			'aiscript:flash:f2:intruder': '4',
		});

		assert.isNull(localStorage.getItem('aiscript:flash:f1:old'));
		assert.strictEqual(localStorage.getItem('aiscript:flash:f1:new'), '3');
		assert.strictEqual(localStorage.getItem('aiscript:flash:f2:keep'), '2');
		assert.isNull(localStorage.getItem('aiscript:flash:f2:intruder'));
	});

	test('空のデータで置き換えると、領域のキーがすべて消える', () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		replaceGroup('flash:f1', {});
		assert.deepStrictEqual(collectGroup('flash:f1'), {});
	});

	test('領域ごとの変えた時刻を記録する (記録がなければ 0)', () => {
		assert.strictEqual(getGroupModifiedAt('flash:f1'), 0);
		setGroupModifiedAt('flash:f1', 100);
		markGroupModified('flash:f2', 200);
		assert.strictEqual(getGroupModifiedAt('flash:f1'), 100);
		assert.strictEqual(getGroupModifiedAt('flash:f2'), 200);
	});

	test('変えた時刻は、端末の時計が遅れていても前の記録より進める', () => {
		setGroupModifiedAt('flash:f1', 1000);
		markGroupModified('flash:f1', 500);
		assert.strictEqual(getGroupModifiedAt('flash:f1'), 1001);
		markGroupModified('flash:f1', 2000);
		assert.strictEqual(getGroupModifiedAt('flash:f1'), 2000);
	});

	test('端末の領域は、セーブデータがある領域と、時刻だけが残る (すべて消した) 領域の和', () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		markGroupModified('flash:f2', 1);
		assert.deepStrictEqual(listLocalGroups().sort(), ['flash:f1', 'flash:f2']);
	});

	test('すべて消すと、セーブデータと時刻の記録がなくなる', () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		localStorage.setItem('preferences', '{}');
		markGroupModified('flash:f1', 1);
		clearAllAiscriptStorage();
		assert.deepStrictEqual(collectAiscriptStorage(), {});
		assert.strictEqual(getGroupModifiedAt('flash:f1'), 0);
		assert.strictEqual(localStorage.getItem('preferences'), '{}');
	});

	test('ファイルから書き戻すときは上書きと足し込みにし、書き戻した領域を返す', () => {
		localStorage.setItem('aiscript:flash:f1:score', '1');
		localStorage.setItem('aiscript:flash:local:score', '5');

		const groups = restoreAiscriptStorage({
			'aiscript:flash:f1:score': '10',
			'aiscript:widget:memo': '"hello"',
			'preferences': '{"evil":true}',
			'aiscript:flash:f1:number': 10,
		});

		assert.strictEqual(localStorage.getItem('aiscript:flash:f1:score'), '10');
		assert.strictEqual(localStorage.getItem('aiscript:widget:memo'), '"hello"');
		assert.strictEqual(localStorage.getItem('aiscript:flash:local:score'), '5');
		assert.isNull(localStorage.getItem('preferences'));
		assert.isNull(localStorage.getItem('aiscript:flash:f1:number'));
		assert.deepStrictEqual(groups.sort(), ['flash:f1', 'widget']);
	});

	test('オブジェクトでないものは書き戻さない (古いファイルや壊れたファイル)', () => {
		assert.deepStrictEqual(restoreAiscriptStorage(undefined), []);
		assert.deepStrictEqual(restoreAiscriptStorage(null), []);
		assert.deepStrictEqual(restoreAiscriptStorage(['aiscript:flash:f1:score']), []);
		assert.strictEqual(localStorage.length, 0);
	});

	test('読み込んだ JSON から、プロファイルとセーブデータを分ける', () => {
		const { profile, aiscriptStorage } = splitAiscriptStorage({
			id: 'p', name: 'main', [AISCRIPT_STORAGE_FIELD]: { 'aiscript:widget:memo': '1' },
		});
		assert.deepStrictEqual(profile, { id: 'p', name: 'main' });
		assert.deepStrictEqual(aiscriptStorage, { 'aiscript:widget:memo': '1' });
	});

	test('エクスポートでは、セーブデータがあるときだけ欄を足す', () => {
		assert.deepStrictEqual(withAiscriptStorage({ id: 'p' }), { id: 'p' });
		localStorage.setItem('aiscript:flash:f1:score', '10');
		assert.deepStrictEqual(withAiscriptStorage({ id: 'p' }), { id: 'p', [AISCRIPT_STORAGE_FIELD]: { 'aiscript:flash:f1:score': '10' } });
	});
});
