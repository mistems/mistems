/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/*
 * MISTEMS: AiScript のセーブデータ (Mk:save) を、設定のプロファイルのエクスポート・インポート・クラウドバックアップに含める。
 * セーブデータは localStorage の `aiscript:<storageKey>:<キー>` に保存される。
 * - Play: `aiscript:flash:<Play の ID>:<キー>`
 * - プラグイン: `aiscript:plugins:<installId>:<キー>`
 * - AiScript のウィジェットとスクラッチパッド: `aiscript:widget:<キー>`
 * ウィジェットとプラグインは ID ごと設定のプロファイルに入っているので、セーブデータも一緒に戻せば、復元したものから読める。
 */

const AISCRIPT_STORAGE_PREFIX = 'aiscript:';

/**
 * エクスポートしたファイルとクラウドバックアップの JSON で、セーブデータを入れる欄の名前。
 * 上流の Misskey で読み込んでも、知らない欄として無視される。
 */
export const AISCRIPT_STORAGE_FIELD = 'aiscriptStorage';

export type AiscriptStorage = Record<string, string>;

/** localStorage から AiScript のセーブデータを集める (値は保存されている文字列のまま) */
export function collectAiscriptStorage(): AiscriptStorage {
	const result: AiscriptStorage = {};
	for (let i = 0; i < window.localStorage.length; i++) {
		const key = window.localStorage.key(i);
		if (key == null || !key.startsWith(AISCRIPT_STORAGE_PREFIX)) continue;
		const value = window.localStorage.getItem(key);
		if (value != null) result[key] = value;
	}
	return result;
}

/**
 * セーブデータを localStorage に書き戻す。
 * バックアップにあるキーは上書きし、この端末だけにあるキーは消さない。
 * ファイルは外から読み込むものなので、AiScript のセーブデータのキーで、値が文字列のものだけを書く。
 */
export function restoreAiscriptStorage(data: unknown): void {
	if (data == null || typeof data !== 'object' || Array.isArray(data)) return;
	for (const [key, value] of Object.entries(data)) {
		if (!key.startsWith(AISCRIPT_STORAGE_PREFIX) || typeof value !== 'string') continue;
		window.localStorage.setItem(key, value);
	}
}

/** 読み込んだ JSON から、設定のプロファイルとセーブデータを分ける */
export function splitAiscriptStorage<T extends Record<string, unknown>>(json: T): { profile: Omit<T, typeof AISCRIPT_STORAGE_FIELD>; aiscriptStorage: unknown } {
	const { [AISCRIPT_STORAGE_FIELD]: aiscriptStorage, ...profile } = json;
	return { profile, aiscriptStorage };
}

/**
 * プロファイルにセーブデータを足したものを返す。
 * JSON にしたときの大きさ (UTF-8 のバイト数) が maxBytes を超えるなら、セーブデータを足さずにプロファイルだけを返す (included: false)。
 * セーブデータが 1 つもなければ、欄を足さない。
 */
export function withAiscriptStorageIfFits<T extends Record<string, unknown>>(profile: T, maxBytes: number): { value: T & { [AISCRIPT_STORAGE_FIELD]?: AiscriptStorage }; included: boolean } {
	const aiscriptStorage = collectAiscriptStorage();
	if (Object.keys(aiscriptStorage).length === 0) return { value: profile, included: true };

	const value = { ...profile, [AISCRIPT_STORAGE_FIELD]: aiscriptStorage };
	if (new TextEncoder().encode(JSON.stringify(value)).length > maxBytes) return { value: profile, included: false };
	return { value, included: true };
}

let aiscriptStorageModifiedAt = 0;

/** セーブデータを変えたときに呼ぶ (自動バックアップが、設定の変更と同じく次の回にバックアップするため) */
export function markAiscriptStorageModified(): void {
	aiscriptStorageModifiedAt = Date.now();
}

export function getAiscriptStorageModifiedAt(): number {
	return aiscriptStorageModifiedAt;
}
