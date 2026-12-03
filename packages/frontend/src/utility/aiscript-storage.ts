/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/*
 * MISTEMS: AiScript のセーブデータ (Mk:save) を、領域ごとに扱う。
 * セーブデータは localStorage の `aiscript:<storageKey>:<キー>` に保存される。
 * - Play: `aiscript:flash:<Play の ID>:<キー>` (領域 `flash:<ID>`)
 * - プラグイン: `aiscript:plugins:<installId>:<キー>` (領域 `plugins:<installId>`)
 * - AiScript のウィジェットとスクラッチパッド: `aiscript:widget:<キー>` (領域 `widget`)
 * 端末の間の同期 (aiscript-storage-sync.ts) と、設定のプロファイルのエクスポート・インポートで使う。
 */

const AISCRIPT_STORAGE_PREFIX = 'aiscript:';
const MODIFIED_AT_KEY = 'mistems:aiscriptStorageSync:modifiedAt';

/** エクスポートしたファイルで、セーブデータを入れる欄の名前。上流の Misskey で読み込んでも、知らない欄として無視される */
export const AISCRIPT_STORAGE_FIELD = 'aiscriptStorage';

export type AiscriptStorage = Record<string, string>;

/** localStorage のキーから領域を決める。セーブデータのキーでなければ null */
export function groupOfKey(key: string): string | null {
	if (!key.startsWith(AISCRIPT_STORAGE_PREFIX)) return null;
	const rest = key.slice(AISCRIPT_STORAGE_PREFIX.length);
	if (rest.startsWith('widget:')) return 'widget';
	const match = /^(flash|plugins):([^:]+):/.exec(rest);
	return match ? `${match[1]}:${match[2]}` : null;
}

/** createAiScriptEnv の storageKey から領域を決める */
export function groupOfStorageKey(storageKey: string): string | null {
	return groupOfKey(`${AISCRIPT_STORAGE_PREFIX}${storageKey}:_`);
}

function aiscriptKeys(): string[] {
	const keys: string[] = [];
	for (let i = 0; i < localStorage.length; i++) {
		const key = localStorage.key(i);
		if (key != null && key.startsWith(AISCRIPT_STORAGE_PREFIX)) keys.push(key);
	}
	return keys;
}

/** セーブデータをすべて集める (値は保存されている文字列のまま) */
export function collectAiscriptStorage(): AiscriptStorage {
	const result: AiscriptStorage = {};
	for (const key of aiscriptKeys()) {
		const value = localStorage.getItem(key);
		if (value != null) result[key] = value;
	}
	return result;
}

/** 1 つの領域のセーブデータを集める */
export function collectGroup(group: string): AiscriptStorage {
	const result: AiscriptStorage = {};
	for (const key of aiscriptKeys()) {
		if (groupOfKey(key) !== group) continue;
		const value = localStorage.getItem(key);
		if (value != null) result[key] = value;
	}
	return result;
}

/** 領域の中身を置き換える。領域の古いキーは消し、その領域のキーで値が文字列のものだけを書く */
export function replaceGroup(group: string, data: AiscriptStorage): void {
	for (const key of aiscriptKeys()) {
		if (groupOfKey(key) === group) localStorage.removeItem(key);
	}
	for (const [key, value] of Object.entries(data)) {
		if (groupOfKey(key) !== group || typeof value !== 'string') continue;
		localStorage.setItem(key, value);
	}
}

function readModifiedAt(): Record<string, number> {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(MODIFIED_AT_KEY) ?? '{}');
		return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, number> : {};
	} catch {
		return {};
	}
}

export function getGroupModifiedAt(group: string): number {
	const value = readModifiedAt()[group];
	return typeof value === 'number' ? value : 0;
}

export function setGroupModifiedAt(group: string, time: number): void {
	localStorage.setItem(MODIFIED_AT_KEY, JSON.stringify({ ...readModifiedAt(), [group]: time }));
}

/**
 * セーブデータを変えたときに呼ぶ。
 * 時刻は前の記録より必ず進める。ほかの端末から取り込んだ時刻 (時計がずれた端末のもの) より端末の時計が遅れていても、変えたほうが新しいと扱われるように
 */
export function markGroupModified(group: string, now = Date.now()): void {
	setGroupModifiedAt(group, Math.max(now, getGroupModifiedAt(group) + 1));
}

/** 端末の領域。セーブデータがある領域と、時刻だけが残る (すべて消した) 領域の和 */
export function listLocalGroups(): string[] {
	const groups = new Set(Object.keys(readModifiedAt()));
	for (const key of aiscriptKeys()) {
		const group = groupOfKey(key);
		if (group != null) groups.add(group);
	}
	return [...groups];
}

/** セーブデータと時刻の記録をすべて消す */
export function clearAllAiscriptStorage(): void {
	for (const key of aiscriptKeys()) localStorage.removeItem(key);
	localStorage.removeItem(MODIFIED_AT_KEY);
}

/**
 * ファイルから読み込んだセーブデータを書き戻す。
 * ファイルにあるキーは上書きし、この端末だけにあるキーは消さない。
 * 外から読み込むものなので、セーブデータのキーで値が文字列のものだけを書く。書き戻した領域を返す。
 */
export function restoreAiscriptStorage(data: unknown): string[] {
	if (data == null || typeof data !== 'object' || Array.isArray(data)) return [];
	const groups = new Set<string>();
	for (const [key, value] of Object.entries(data)) {
		const group = groupOfKey(key);
		if (group == null || typeof value !== 'string') continue;
		localStorage.setItem(key, value);
		groups.add(group);
	}
	return [...groups];
}

/** 読み込んだ JSON から、設定のプロファイルとセーブデータを分ける */
export function splitAiscriptStorage<T extends Record<string, unknown>>(json: T): { profile: Omit<T, typeof AISCRIPT_STORAGE_FIELD>; aiscriptStorage: unknown } {
	const { [AISCRIPT_STORAGE_FIELD]: aiscriptStorage, ...profile } = json;
	return { profile, aiscriptStorage };
}

/** エクスポートするプロファイルに、セーブデータを足す。セーブデータがなければ欄を足さない */
export function withAiscriptStorage<T extends Record<string, unknown>>(profile: T): T & { [AISCRIPT_STORAGE_FIELD]?: AiscriptStorage } {
	const aiscriptStorage = collectAiscriptStorage();
	if (Object.keys(aiscriptStorage).length === 0) return profile;
	return { ...profile, [AISCRIPT_STORAGE_FIELD]: aiscriptStorage };
}
