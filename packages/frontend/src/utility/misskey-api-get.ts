/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';

/**
 * バックエンドで meta.allowGet: true のエンドポイント。
 * misskey-js の型には GET を受け付けるかどうかの情報がないので、ここに持つ。
 * test/unit/misskey-api-get.test.ts がバックエンドのソースと突き合わせる。
 */
export const getAllowedEndpoints = [
	'bubble-game/ranking',
	'charts/active-users',
	'charts/ap-request',
	'charts/drive',
	'charts/federation',
	'charts/instance',
	'charts/notes',
	'charts/user/drive',
	'charts/user/following',
	'charts/user/notes',
	'charts/user/pv',
	'charts/user/reactions',
	'charts/users',
	'emoji',
	'emojis',
	'federation/instances',
	'federation/stats',
	'fetch-rss',
	'get-online-users-count',
	'hashtags/list',
	'hashtags/trend',
	'meta',
	'notes/featured',
	'retention',
	'server-info',
	'stats',
	'users/featured-notes',
] as const satisfies readonly (keyof Misskey.Endpoints)[];

/**
 * エンドポイントのファイルではなく、ApiServerService に直接書かれた GET を受け付けるルート。
 * test/unit/misskey-api-get.test.ts が ApiServerService のソースと突き合わせる。
 */
export const getRoutesOutsideEndpoints = [
	'clear-browser-cache',
] as const satisfies readonly (keyof Misskey.Endpoints)[];

export type GetAllowedEndpoint = typeof getAllowedEndpoints[number] | typeof getRoutesOutsideEndpoints[number];

/** GET のクエリで送れる値。配列とオブジェクトはバックエンドで元の型に戻せないので送らない */
export type GetSafeValue = string | number | boolean | null | undefined;
export type GetSafeParams = Record<string, GetSafeValue>;

/** キャッシュキーを載せるクエリの名前。エンドポイントの paramDef にはなく、エンドポイントは読まない */
export const CACHE_KEY_PARAM = '_v';

/**
 * GET のクエリ文字列 (先頭の ? を含む) を作る。
 * null と undefined は送らない。送ると文字列の "null" や "undefined" として届くためである。
 * 送るものがなければ空の文字列を返し、CDN のキャッシュキーを 1 つにそろえる。
 */
export function buildGetQuery(data: GetSafeParams, cacheKey?: string): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(data)) {
		if (value == null) continue;
		query.append(key, String(value));
	}
	if (cacheKey != null) query.append(CACHE_KEY_PARAM, cacheKey);
	const str = query.toString();
	return str === '' ? '' : `?${str}`;
}

/**
 * 時刻を intervalMs 単位に切り捨てた値を返す。
 * 定期的に再取得する呼び出しのキャッシュキーにすると、cacheSec が長いエンドポイントでも
 * 少なくとも intervalMs ごとに新しい結果を取れる。同じ区間のリクエストは CDN で共有される。
 */
export function timeBucketCacheKey(intervalMs: number, now = Date.now()): string {
	return Math.floor(now / intervalMs).toString();
}
