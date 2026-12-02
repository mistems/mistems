/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/*
 * MISTEMS: AiScript のセーブデータ (Play・プラグイン・ウィジェット) を、同期をオンにした端末の間でそろえる。
 * アカウントのレジストリ (client / aiscriptStorage) に、領域ごとに { data, modifiedAt } を置き、変えた時刻が新しいほうを採る。
 * 送るのは保存から 1 分後 (続けて保存したら 1 回にまとめる)、取りに行くのは起動時と Play を始める直前。
 * 設定のプロファイルの自動バックアップとは別の仕組みである (意図せず保存・上書きしないため)。
 */

import {
	clearAllAiscriptStorage,
	collectGroup,
	getGroupModifiedAt,
	groupOfStorageKey,
	listLocalGroups,
	markGroupModified,
	replaceGroup,
	setGroupModifiedAt,
} from '@/utility/aiscript-storage.js';
import type { AiscriptStorage } from '@/utility/aiscript-storage.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { store } from '@/store.js';

const SCOPE = ['client', 'aiscriptStorage'];
export const PUSH_DELAY_MS = 60 * 1000;
// API が受け取れる大きさ (1MB) から、ほかの引数の分を引いた値
const MAX_BYTES = 1000 * 1000;

type RemoteGroup = { data: AiscriptStorage; modifiedAt: number };

const pendingPushes = new Map<string, number>();
let warnedTooLarge = false;

function isRemoteGroup(value: unknown): value is RemoteGroup {
	if (value == null || typeof value !== 'object') return false;
	const { data, modifiedAt } = value as Partial<RemoteGroup>;
	return typeof modifiedAt === 'number' && data != null && typeof data === 'object' && !Array.isArray(data);
}

async function push(group: string): Promise<void> {
	const value: RemoteGroup = { data: collectGroup(group), modifiedAt: getGroupModifiedAt(group) };
	if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_BYTES) {
		if (!warnedTooLarge) {
			warnedTooLarge = true;
			os.toast(i18n.ts._mistemsAiscriptStorage.tooLarge);
		}
		return;
	}
	await misskeyApi('i/registry/set', { scope: SCOPE, key: group, value });
}

function schedulePush(group: string): void {
	if (!store.s.enableAiscriptStorageSync) return;
	// 予定に入っていれば、その予定で今の中身を送る (続けて保存しても 1 回にまとめる)
	if (pendingPushes.has(group)) return;
	pendingPushes.set(group, window.setTimeout(() => {
		pendingPushes.delete(group);
		push(group).catch(() => { /* 次に保存したときに送り直す */ });
	}, PUSH_DELAY_MS));
}

/** 予定に残っている領域をすぐに送る (ページが見えなくなったとき) */
export async function flushAiscriptStoragePushes(): Promise<void> {
	const groups = [...pendingPushes.keys()];
	for (const group of groups) {
		window.clearTimeout(pendingPushes.get(group));
		pendingPushes.delete(group);
	}
	await Promise.all(groups.map(group => push(group).catch(() => { /* nop */ })));
}

/** Mk:save・Mk:remove のあとに呼ぶ。オフでも時刻は記録する (あとでオンにしたときに新しさを比べるため) */
export function onAiscriptStorageChanged(storageKey: string): void {
	const group = groupOfStorageKey(storageKey);
	if (group == null) return;
	markGroupModified(group);
	schedulePush(group);
}

/** ファイルからセーブデータをインポートしたあとに呼ぶ */
export function onAiscriptStorageImported(groups: string[]): void {
	for (const group of groups) {
		markGroupModified(group);
		schedulePush(group);
	}
}

function applyRemoteGroup(group: string, remote: unknown): void {
	if (!isRemoteGroup(remote)) return;
	const local = getGroupModifiedAt(group);
	if (remote.modifiedAt > local) {
		replaceGroup(group, remote.data);
		setGroupModifiedAt(group, remote.modifiedAt);
	} else if (remote.modifiedAt < local) {
		schedulePush(group);
	}
}

async function getAllRemote(): Promise<Record<string, unknown>> {
	return await misskeyApi('i/registry/get-all', { scope: SCOPE }) as Record<string, unknown>;
}

/** 起動時に呼ぶ。サーバーの全件を読み、サーバーにない端末の領域は送る予定にする */
export async function pullAllAiscriptStorage(): Promise<void> {
	if (!store.s.enableAiscriptStorageSync) return;
	const remote = await getAllRemote();
	for (const [group, value] of Object.entries(remote)) applyRemoteGroup(group, value);
	for (const group of listLocalGroups()) {
		if (!(group in remote)) schedulePush(group);
	}
}

/** Play を始める直前に呼ぶ。読めなければ (オフライン・サーバーにない) 端末のデータのまま */
export async function pullAiscriptStorageGroup(group: string): Promise<void> {
	if (!store.s.enableAiscriptStorageSync) return;
	let remote: unknown;
	try {
		remote = await misskeyApi('i/registry/get', { scope: SCOPE, key: group });
	} catch {
		return;
	}
	applyRemoteGroup(group, remote);
}

async function pushAllLocalGroups(): Promise<void> {
	const now = Date.now();
	for (const group of listLocalGroups()) {
		// 同期の前に保存した (時刻のない) 領域は、今の時刻で送る。ほかの端末で 0 のまま負けないように
		if (getGroupModifiedAt(group) === 0) setGroupModifiedAt(group, now);
		await push(group);
	}
}

/** 同期をオンにする。サーバーにデータがあれば、どちらを残すかを選ばせる。オンにできたら true */
export async function enableAiscriptStorageSync(): Promise<boolean> {
	const remote = await getAllRemote();
	const remoteGroups = Object.keys(remote);

	if (remoteGroups.length > 0) {
		const { canceled, result } = await os.select({
			title: i18n.ts._mistemsAiscriptStorage.conflictTitle,
			text: i18n.ts._mistemsAiscriptStorage.conflictText,
			items: [{
				label: i18n.ts.preferenceSyncConflictChoiceServer,
				value: 'remote' as const,
			}, {
				label: i18n.ts.preferenceSyncConflictChoiceDevice,
				value: 'local' as const,
			}, {
				label: i18n.ts.preferenceSyncConflictChoiceCancel,
				value: null,
			}],
			default: 'remote',
		});
		if (canceled || result == null) return false;

		if (result === 'remote') {
			clearAllAiscriptStorage();
			for (const [group, value] of Object.entries(remote)) {
				if (!isRemoteGroup(value)) continue;
				replaceGroup(group, value.data);
				setGroupModifiedAt(group, value.modifiedAt);
			}
		} else {
			for (const group of remoteGroups) {
				await misskeyApi('i/registry/remove', { scope: SCOPE, key: group });
			}
			await pushAllLocalGroups();
		}
	} else {
		await pushAllLocalGroups();
	}

	store.set('enableAiscriptStorageSync', true);
	return true;
}

/** 同期をオフにする。サーバーのデータは消さない (もう一度オンにしたときに選べる) */
export function disableAiscriptStorageSync(): void {
	for (const timer of pendingPushes.values()) window.clearTimeout(timer);
	pendingPushes.clear();
	store.set('enableAiscriptStorageSync', false);
}
