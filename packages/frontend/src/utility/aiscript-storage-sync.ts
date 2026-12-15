/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/*
 * MISTEMS: AiScript のセーブデータ (Play・プラグイン・ウィジェット) を、同期をオンにした端末の間でそろえる。
 * アカウントのレジストリ (client / aiscriptStorage) に、領域ごとに { data, modifiedAt } を置き、変えた時刻が新しいほうを採る。
 * 送るのは保存から 1 分後 (続けて保存したら 1 回にまとめる)、取りに行くのは起動時と Play を始める直前。
 * 設定のプロファイルの自動バックアップとは別の仕組みである (意図せず保存・上書きしないため)。
 * セーブデータは端末で 1 つなので、同期をオンにしたアカウントでログインしているときだけ同期する。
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
import { $i } from '@/i.js';

const SCOPE = ['client', 'aiscriptStorage'];
export const PUSH_DELAY_MS = 60 * 1000;
// Play を始める前に待つ上限。過ぎたら端末のデータのまま始める
const PULL_TIMEOUT_MS = 3 * 1000;
// レジストリの値の上限の目安 (i/registry/set のリクエストの上限 1MB から、キーなどの分の余裕を引いたもの)
const MAX_BYTES = 1000 * 1000;
const GROUP_PATTERN = /^(widget|flash:[^:]+|plugins:[^:]+)$/;

type RemoteGroup = { data: AiscriptStorage; modifiedAt: number };

const pendingPushes = new Map<string, number>();
let warnedTooLarge = false;
// 起動時の読み込みが終わるまでに保存された領域。起動時に保存するプラグインが、同期前の値でほかの端末のデータを上書きしないように、時刻を付けるのを待つ
let initialPullDone = false;
const changedBeforeInitialPull = new Set<string>();

/** この端末で、今のアカウントのセーブデータを同期しているか */
export function isAiscriptStorageSyncEnabled(): boolean {
	return $i != null && store.s.aiscriptStorageSyncUserId === $i.id;
}

function isRemoteGroup(value: unknown): value is RemoteGroup {
	if (value == null || typeof value !== 'object') return false;
	const { data, modifiedAt } = value as Partial<RemoteGroup>;
	return Number.isFinite(modifiedAt) && data != null && typeof data === 'object' && !Array.isArray(data);
}

/** サーバーの中身が端末より新しければ、端末の領域を置き換える。置き換えたら true */
function replaceIfNewer(group: string, remote: unknown): boolean {
	if (!isRemoteGroup(remote) || remote.modifiedAt <= getGroupModifiedAt(group)) return false;
	replaceGroup(group, remote.data);
	setGroupModifiedAt(group, remote.modifiedAt);
	return true;
}

async function setRemote(group: string): Promise<void> {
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

/** 領域を送る。送るまでの間にほかの端末がもっと新しいデータを送っていたら、送らずにそれを取り込む */
async function push(group: string): Promise<void> {
	// 予定に入れたあとで、オフにしたりアカウントを切り替えたりしていれば送らない
	if (!isAiscriptStorageSyncEnabled()) return;
	let remote: unknown = null;
	try {
		remote = await misskeyApi('i/registry/get', { scope: SCOPE, key: group });
	} catch {
		// サーバーにまだない (NO_SUCH_KEY) など
	}
	if (replaceIfNewer(group, remote)) return;
	await setRemote(group);
}

function schedulePush(group: string): void {
	if (!isAiscriptStorageSyncEnabled()) return;
	// 予定に入っていれば、その予定で今の中身を送る (続けて保存しても 1 回にまとめる)
	if (pendingPushes.has(group)) return;
	pendingPushes.set(group, window.setTimeout(() => {
		pendingPushes.delete(group);
		// 送れなければ、次に保存したときか、次に起動したとき (サーバーより新しい領域を送る) に送り直す
		push(group).catch(() => { /* nop */ });
	}, PUSH_DELAY_MS));
}

/** 予定に残っている領域をすぐに送る (ページが見えなくなったとき、ログアウトの前) */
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
	if (isAiscriptStorageSyncEnabled() && !initialPullDone) {
		changedBeforeInitialPull.add(group);
		return;
	}
	markGroupModified(group);
	schedulePush(group);
}

/** ファイルや設定のバックアップからセーブデータを書き戻したあとに呼ぶ */
export function onAiscriptStorageImported(groups: string[]): void {
	for (const group of groups) {
		markGroupModified(group);
		schedulePush(group);
	}
}

/** サーバーの中身と比べ、サーバーが新しければ取り込み、端末が新しければ送る予定にする */
function applyRemoteGroup(group: string, remote: unknown): void {
	if (!isRemoteGroup(remote)) return;
	if (replaceIfNewer(group, remote)) return;
	if (remote.modifiedAt < getGroupModifiedAt(group)) schedulePush(group);
}

async function getAllRemote(): Promise<Record<string, unknown>> {
	const all = await misskeyApi('i/registry/get-all', { scope: SCOPE }) as Record<string, unknown>;
	// 知らない名前の領域は扱わない (サーバーの中身が壊れていても、端末のほかのデータに触れない)
	return Object.fromEntries(Object.entries(all).filter(([group]) => GROUP_PATTERN.test(group)));
}

/** 起動時に呼ぶ。サーバーの全件を読み、サーバーにない端末の領域は送る予定にする */
export async function pullAllAiscriptStorage(): Promise<void> {
	let remote: Record<string, unknown> = {};
	try {
		if (!isAiscriptStorageSyncEnabled()) return;
		remote = await getAllRemote();
		for (const [group, value] of Object.entries(remote)) applyRemoteGroup(group, value);
		for (const group of listLocalGroups()) {
			if (!(group in remote)) schedulePush(group);
		}
	} finally {
		initialPullDone = true;
		// 読み込みの前の保存は、サーバーにその領域があれば読み込みを採る。なければ (読めなかったときも) 今の時刻を付けて送る
		for (const group of changedBeforeInitialPull) {
			if (group in remote) continue;
			markGroupModified(group);
			schedulePush(group);
		}
		changedBeforeInitialPull.clear();
	}
}

/** Play を始める直前に呼ぶ。読めなければ (オフライン・サーバーにない・応答が遅い) 端末のデータのまま */
export async function pullAiscriptStorageGroup(group: string): Promise<void> {
	if (!isAiscriptStorageSyncEnabled()) return;
	let timer: number | undefined;
	const timeout = new Promise<null>(resolve => { timer = window.setTimeout(() => resolve(null), PULL_TIMEOUT_MS); });
	let remote: unknown;
	try {
		remote = await Promise.race([misskeyApi('i/registry/get', { scope: SCOPE, key: group }), timeout]);
	} catch {
		return;
	} finally {
		window.clearTimeout(timer);
	}
	applyRemoteGroup(group, remote);
}

async function pushAllLocalGroups(): Promise<void> {
	const now = Date.now();
	for (const group of listLocalGroups()) {
		// 同期の前に保存した (時刻のない) 領域は、今の時刻で送る。ほかの端末で 0 のまま負けないように
		if (getGroupModifiedAt(group) === 0) setGroupModifiedAt(group, now);
		await setRemote(group);
	}
}

/** 同期をオンにする。サーバーにデータがあれば、どちらを残すかを選ばせる。オンにできたら true */
export async function enableAiscriptStorageSync(): Promise<boolean> {
	if ($i == null) return false;
	const userId = $i.id;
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

	store.set('aiscriptStorageSyncUserId', userId);
	initialPullDone = true;
	return true;
}

/** 同期をオフにする。サーバーのデータは消さない (もう一度オンにしたときに選べる) */
export function disableAiscriptStorageSync(): void {
	for (const timer of pendingPushes.values()) window.clearTimeout(timer);
	pendingPushes.clear();
	store.set('aiscriptStorageSyncUserId', null);
}
