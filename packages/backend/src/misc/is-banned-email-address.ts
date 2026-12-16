/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { testRe2 } from '@/misc/re2-cache.js';

const regexpEntryPattern = /^\/(.+)\/(.*)$/;

/**
 * メールアドレスが、ブロックするメールドメインの設定 (meta.bannedEmailDomains) のどれかに当たるかを返す。
 * 1 行ごとに次のどれかとして扱う。大文字と小文字は区別しない。
 * - `/正規表現/フラグ`: 小文字にしたアドレス全体に照らす (re2。ワードミュートと同じ書き方)。読めない正規表現の行は無視する
 * - `@` を含む行: アドレス全体。登録しようとしたアドレスの `+` タグを外したものとも比べる
 * - それ以外: ドメイン。サブドメインも含む
 */
export function isBannedEmailAddress(bannedEntries: string[], emailAddress: string): boolean {
	const address = emailAddress.trim().toLowerCase();
	const at = address.lastIndexOf('@');
	if (at <= 0) return false;

	const localPart = address.slice(0, at);
	const domain = address.slice(at + 1);
	const addressWithoutTag = `${localPart.split('+')[0]}@${domain}`;

	return bannedEntries.some(rawEntry => {
		const entry = rawEntry.trim();
		if (entry === '') return false;

		const regexp = entry.match(regexpEntryPattern);
		if (regexp != null) {
			try {
				return testRe2(regexp[1], regexp[2], address);
			} catch {
				return false;
			}
		}

		const lowerEntry = entry.toLowerCase();
		if (lowerEntry.includes('@')) {
			return lowerEntry === address || lowerEntry === addressWithoutTag;
		}

		return `.${domain}`.endsWith(`.${lowerEntry}`);
	});
}
