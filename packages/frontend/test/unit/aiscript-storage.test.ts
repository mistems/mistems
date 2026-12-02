/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';
import {
	AISCRIPT_STORAGE_FIELD,
	collectAiscriptStorage,
	getAiscriptStorageModifiedAt,
	markAiscriptStorageModified,
	restoreAiscriptStorage,
	splitAiscriptStorage,
	withAiscriptStorageIfFits,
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

describe('AiScript のセーブデータを設定のプロファイルと一緒に扱う', () => {
	const original = globalThis.localStorage;

	beforeEach(() => {
		vi.stubGlobal('localStorage', createStorage());
	});

	afterEach(() => {
		vi.stubGlobal('localStorage', original);
	});

	test('Play・プラグイン・ウィジェットのセーブデータだけを集める', () => {
		window.localStorage.setItem('aiscript:flash:f1:score', '10');
		window.localStorage.setItem('aiscript:plugins:p1:count', '"a"');
		window.localStorage.setItem('aiscript:widget:memo', '{"x":1}');
		window.localStorage.setItem('preferences', '{}');
		window.localStorage.setItem('account', '{}');

		assert.deepStrictEqual(collectAiscriptStorage(), {
			'aiscript:flash:f1:score': '10',
			'aiscript:plugins:p1:count': '"a"',
			'aiscript:widget:memo': '{"x":1}',
		});
	});

	test('書き戻すときは、バックアップにあるキーを上書きし、この端末だけのキーは残す', () => {
		window.localStorage.setItem('aiscript:flash:f1:score', '1');
		window.localStorage.setItem('aiscript:flash:local-only:score', '5');

		restoreAiscriptStorage({
			'aiscript:flash:f1:score': '10',
			'aiscript:widget:memo': '"hello"',
		});

		assert.strictEqual(window.localStorage.getItem('aiscript:flash:f1:score'), '10');
		assert.strictEqual(window.localStorage.getItem('aiscript:widget:memo'), '"hello"');
		assert.strictEqual(window.localStorage.getItem('aiscript:flash:local-only:score'), '5');
	});

	test('AiScript のセーブデータ以外のキーや、文字列でない値は書き戻さない', () => {
		restoreAiscriptStorage({
			'preferences': '{"evil":true}',
			'aiscript:flash:f1:score': 10,
			'aiscript:flash:f1:name': '"ok"',
		});

		assert.isNull(window.localStorage.getItem('preferences'));
		assert.isNull(window.localStorage.getItem('aiscript:flash:f1:score'));
		assert.strictEqual(window.localStorage.getItem('aiscript:flash:f1:name'), '"ok"');
	});

	test('オブジェクトでないものは書き戻さない (古いファイルや壊れたファイル)', () => {
		restoreAiscriptStorage(undefined);
		restoreAiscriptStorage(null);
		restoreAiscriptStorage('aiscript:flash:f1:score');
		restoreAiscriptStorage(['aiscript:flash:f1:score']);
		assert.strictEqual(window.localStorage.length, 0);
	});

	test('読み込んだ JSON から、プロファイルとセーブデータを分ける', () => {
		const { profile, aiscriptStorage } = splitAiscriptStorage({
			id: 'p', name: 'main', [AISCRIPT_STORAGE_FIELD]: { 'aiscript:widget:memo': '1' },
		});

		assert.deepStrictEqual(profile, { id: 'p', name: 'main' });
		assert.deepStrictEqual(aiscriptStorage, { 'aiscript:widget:memo': '1' });
	});

	test('セーブデータの欄がない古いファイルは、プロファイルをそのまま返す', () => {
		const { profile, aiscriptStorage } = splitAiscriptStorage({ id: 'p', name: 'main' });

		assert.deepStrictEqual(profile, { id: 'p', name: 'main' });
		assert.isUndefined(aiscriptStorage);
	});

	test('大きさの上限に収まれば、プロファイルにセーブデータを足す', () => {
		window.localStorage.setItem('aiscript:flash:f1:score', '10');

		const { value, included } = withAiscriptStorageIfFits({ id: 'p' }, 1024);

		assert.isTrue(included);
		assert.deepStrictEqual(value, { id: 'p', [AISCRIPT_STORAGE_FIELD]: { 'aiscript:flash:f1:score': '10' } });
	});

	test('大きさの上限を超えるなら、セーブデータを足さずにプロファイルだけを返す', () => {
		window.localStorage.setItem('aiscript:flash:f1:big', '"' + 'あ'.repeat(400) + '"');

		const { value, included } = withAiscriptStorageIfFits({ id: 'p' }, 1024);

		assert.isFalse(included);
		assert.deepStrictEqual(value, { id: 'p' });
	});

	test('セーブデータがなければ、欄を足さない', () => {
		const { value, included } = withAiscriptStorageIfFits({ id: 'p' }, 1024);

		assert.isTrue(included);
		assert.deepStrictEqual(value, { id: 'p' });
	});

	test('セーブデータを変えた時刻を覚える', () => {
		const before = getAiscriptStorageModifiedAt();
		markAiscriptStorageModified();
		assert.isAtLeast(getAiscriptStorageModifiedAt(), before);
		assert.isAbove(getAiscriptStorageModifiedAt(), 0);
	});
});
