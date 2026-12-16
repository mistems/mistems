/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { isBannedEmailAddress } from '@/misc/is-banned-email-address.js';

describe(isBannedEmailAddress, () => {
	describe('ドメイン', () => {
		test('ドメインが一致すれば弾く', () => {
			expect(isBannedEmailAddress(['spam.example'], 'foo@spam.example')).toBe(true);
		});

		test('サブドメインも弾く', () => {
			expect(isBannedEmailAddress(['spam.example'], 'foo@mail.spam.example')).toBe(true);
		});

		test('名前の末尾が同じだけの別のドメインは弾かない', () => {
			expect(isBannedEmailAddress(['spam.example'], 'foo@notspam.example')).toBe(false);
		});

		test('大文字と小文字を区別しない', () => {
			expect(isBannedEmailAddress(['Spam.Example'], 'foo@SPAM.example')).toBe(true);
		});
	});

	describe('アドレス全体', () => {
		test('アドレスが一致すれば弾く', () => {
			expect(isBannedEmailAddress(['foo@mail.example'], 'Foo@Mail.example')).toBe(true);
		});

		test('+ タグを付けたアドレスも弾く', () => {
			expect(isBannedEmailAddress(['foo@mail.example'], 'foo+abc-def@mail.example')).toBe(true);
		});

		test('同じドメインの別のアドレスは弾かない', () => {
			expect(isBannedEmailAddress(['foo@mail.example'], 'bar@mail.example')).toBe(false);
			expect(isBannedEmailAddress(['foo@mail.example'], 'foobar@mail.example')).toBe(false);
		});

		test('+ タグ付きで書いた行は、そのアドレスだけを弾く', () => {
			expect(isBannedEmailAddress(['foo+x@mail.example'], 'foo+x@mail.example')).toBe(true);
			expect(isBannedEmailAddress(['foo+x@mail.example'], 'foo@mail.example')).toBe(false);
		});
	});

	describe('正規表現', () => {
		test('小文字にしたアドレス全体に照らす', () => {
			const entries = ['/^(hello|support)@.+\\.example$/'];
			expect(isBannedEmailAddress(entries, 'Hello@ai-product.example')).toBe(true);
			expect(isBannedEmailAddress(entries, 'support@another.example')).toBe(true);
			expect(isBannedEmailAddress(entries, 'hello@gmail.com')).toBe(false);
			expect(isBannedEmailAddress(entries, 'alice@ai-product.example')).toBe(false);
		});

		test('フラグを使える', () => {
			expect(isBannedEmailAddress(['/^spam\\d+@/i'], 'spam123@mail.example')).toBe(true);
		});

		test('re2 で使えない書き方 (先読みなど) の行は無視する', () => {
			expect(isBannedEmailAddress(['/^(?!alice)/'], 'foo@mail.example')).toBe(false);
		});

		test('読めない正規表現の行は無視し、ほかの行で判定する', () => {
			expect(isBannedEmailAddress(['/(/', 'mail.example'], 'foo@mail.example')).toBe(true);
			expect(isBannedEmailAddress(['/(/'], 'foo@mail.example')).toBe(false);
		});
	});

	test('空の行は無視する', () => {
		expect(isBannedEmailAddress(['', '  '], 'foo@mail.example')).toBe(false);
	});

	test('@ のない文字列は弾かない', () => {
		expect(isBannedEmailAddress(['mail.example'], 'mail.example')).toBe(false);
	});
});
