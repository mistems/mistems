/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import * as assert from 'assert';
import { beforeAll, describe, test, vi } from 'vitest';
import { api, post, signup, successfulApiCall } from '../utils.js';
import type * as misskey from 'misskey-js';

describe('ハッシュタグ', () => {
	let alice: misskey.entities.SignupResponse;
	let bob: misskey.entities.SignupResponse;

	// プロフィールに付けているタグ (attachedLocalUsersCount = 2)
	const attachedTag = 'attached_tag';
	// プロフィールに付けたあと外したタグ (attachedLocalUsersCount = 0、mentioned も 0)
	const detachedTag = 'detached_tag';
	// ノートで使っただけのタグ (attached*UsersCount = 0)
	const mentionedTag = 'mentioned_tag';

	// プロフィールやノートからのハッシュタグの更新は応答を待たずに行われるので、反映されるまで待つ
	const waitForHashtag = async (tag: string, expected: { attachedUsersCount: number; mentionedUsersCount: number }) => {
		await vi.waitFor(async () => {
			const res = await api('hashtags/show', { tag });
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.body.attachedUsersCount, expected.attachedUsersCount);
			assert.strictEqual(res.body.mentionedUsersCount, expected.mentionedUsersCount);
		}, { timeout: 10000, interval: 100 });
	};

	const list = async (params: Omit<misskey.Endpoints['hashtags/list']['req'], 'sort' | 'limit'>) => {
		const res = await successfulApiCall({
			endpoint: 'hashtags/list',
			parameters: { ...params, sort: '+attachedLocalUsers', limit: 100 },
			user: alice,
		});
		return res.map(tag => tag.tag).sort();
	};

	beforeAll(async () => {
		alice = await signup({ username: 'alice' });
		bob = await signup({ username: 'bob' });

		await successfulApiCall({ endpoint: 'i/update', parameters: { description: `#${attachedTag} #${detachedTag}` }, user: alice });
		await waitForHashtag(detachedTag, { attachedUsersCount: 1, mentionedUsersCount: 0 });
		await successfulApiCall({ endpoint: 'i/update', parameters: { description: `#${attachedTag}` }, user: alice });
		await successfulApiCall({ endpoint: 'i/update', parameters: { description: `#${attachedTag}` }, user: bob });
		await post(alice, { text: `#${mentionedTag}` });

		await waitForHashtag(attachedTag, { attachedUsersCount: 2, mentionedUsersCount: 0 });
		await waitForHashtag(detachedTag, { attachedUsersCount: 0, mentionedUsersCount: 0 });
		await waitForHashtag(mentionedTag, { attachedUsersCount: 0, mentionedUsersCount: 1 });
	}, 1000 * 60 * 2);

	describe('hashtags/list', () => {
		test('条件を付けなければ、すべてのタグを返す', async () => {
			assert.deepStrictEqual(await list({}), [attachedTag, detachedTag, mentionedTag].sort());
		});

		test('attachedToUserOnly では、ユーザーが付けているタグだけを返す', async () => {
			assert.deepStrictEqual(await list({ attachedToUserOnly: true }), [attachedTag]);
		});

		test('attachedToLocalUserOnly では、ローカルのユーザーが付けているタグだけを返す', async () => {
			assert.deepStrictEqual(await list({ attachedToLocalUserOnly: true }), [attachedTag]);
		});

		test('attachedToRemoteUserOnly では、リモートのユーザーが付けているタグだけを返す', async () => {
			assert.deepStrictEqual(await list({ attachedToRemoteUserOnly: true }), []);
		});

		test('attachedToLocalUserOnly では、件数の多い順に並べられる', async () => {
			await successfulApiCall({ endpoint: 'i/update', parameters: { description: `#${attachedTag} #only_alice_tag` }, user: alice });
			await waitForHashtag('only_alice_tag', { attachedUsersCount: 1, mentionedUsersCount: 0 });

			const res = await successfulApiCall({
				endpoint: 'hashtags/list',
				parameters: { attachedToLocalUserOnly: true, sort: '+attachedLocalUsers', limit: 100 },
				user: alice,
			});
			assert.deepStrictEqual(res.map(tag => [tag.tag, tag.attachedLocalUsersCount]), [[attachedTag, 2], ['only_alice_tag', 1]]);
		});
	});
});
