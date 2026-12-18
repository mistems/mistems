/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { shouldCheckRemoteUserFamiliarity } from '@/misc/should-check-remote-user-familiarity.js';

describe(shouldCheckRemoteUserFamiliarity, () => {
	const local = { host: null, userHost: null };
	const remote = { host: 'remote.example', userHost: 'remote.example' };

	test('ローカルのノートの中身のないリノートは対象にしない', () => {
		expect(shouldCheckRemoteUserFamiliarity({ mentionedUsers: [], renote: local, isPureRenote: true })).toBe(false);
	});

	test('ローカルのノートの引用は対象にする', () => {
		expect(shouldCheckRemoteUserFamiliarity({ mentionedUsers: [], renote: local, isPureRenote: false })).toBe(true);
	});

	test('ローカルのノートへのリプライは対象にする', () => {
		expect(shouldCheckRemoteUserFamiliarity({ mentionedUsers: [], reply: local, isPureRenote: false })).toBe(true);
	});

	test('ローカルのユーザーへのメンションは対象にする', () => {
		expect(shouldCheckRemoteUserFamiliarity({ mentionedUsers: [remote, local], isPureRenote: false })).toBe(true);
	});

	test('リモートのノートへのリプライ・引用と、リモートのユーザーへのメンションは対象にしない', () => {
		expect(shouldCheckRemoteUserFamiliarity({ mentionedUsers: [remote], reply: remote, renote: remote, isPureRenote: false })).toBe(false);
	});

	test('リプライもリノートもメンションもないノートは対象にしない', () => {
		expect(shouldCheckRemoteUserFamiliarity({ mentionedUsers: [], reply: null, renote: null, isPureRenote: false })).toBe(false);
	});
});
