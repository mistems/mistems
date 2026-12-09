/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import {
	compareRemoteIds,
	extractMastodonNoteRefs,
	extractMisskeyNoteRefs,
} from '@/core/ChannelFederationPollService.js';

describe('ChannelFederationPollService', () => {
	describe('compareRemoteIds', () => {
		test('Misskey の ID (同じ長さ) は辞書順で比べる', () => {
			expect(compareRemoteIds('aujbk79hp6', 'aujbm6pg3x')).toBeLessThan(0);
			expect(compareRemoteIds('aujbm6pg3x', 'aujbk79hp6')).toBeGreaterThan(0);
			expect(compareRemoteIds('aujbm6pg3x', 'aujbm6pg3x')).toBe(0);
		});

		test('Mastodon の ID (数字) は、桁の多いほうが大きい', () => {
			expect(compareRemoteIds('99', '100')).toBeLessThan(0);
			expect(compareRemoteIds('113000000000000001', '113000000000000000')).toBeGreaterThan(0);
		});
	});

	describe('extractMisskeyNoteRefs', () => {
		test('相手のローカルのノートだけを取り出し、uri がなければ相手の URL を作る', () => {
			const refs = extractMisskeyNoteRefs('b.example', [
				{ id: 'a1', uri: null, user: { host: null } },
				{ id: 'a2', uri: 'https://c.example/notes/x', user: { host: 'c.example' } },
				{ id: 'a3', uri: 'https://b.example/notes/a3', user: { host: null } },
				{ uri: 'https://b.example/notes/noid', user: { host: null } },
				null,
				'garbage',
			]);
			expect(refs).toEqual([
				{ id: 'a1', uri: 'https://b.example/notes/a1' },
				{ id: 'a3', uri: 'https://b.example/notes/a3' },
			]);
		});

		test('配列でなければ空', () => {
			expect(extractMisskeyNoteRefs('b.example', { error: {} })).toEqual([]);
		});
	});

	describe('extractMastodonNoteRefs', () => {
		test('id と uri のある投稿だけを取り出す', () => {
			const refs = extractMastodonNoteRefs([
				{ id: '1', uri: 'https://m.example/users/u/statuses/1' },
				{ id: '2' },
				{ uri: 'https://m.example/users/u/statuses/3' },
			]);
			expect(refs).toEqual([{ id: '1', uri: 'https://m.example/users/u/statuses/1' }]);
		});

		test('配列でなければ空', () => {
			expect(extractMastodonNoteRefs(null)).toEqual([]);
		});
	});
});
