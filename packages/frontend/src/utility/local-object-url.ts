/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * ブラウザの中だけにある画像の URL (`URL.createObjectURL` の `blob:` と `data:`) かどうかを返す。
 * これらはサーバーのメディアプロキシからは読めないので、プロキシを通さずにそのまま表示する。
 */
export function isLocalObjectUrl(url: string): boolean {
	return url.startsWith('blob:') || url.startsWith('data:');
}
