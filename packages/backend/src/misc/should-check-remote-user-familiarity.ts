/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * リモートのユーザーのノートを、MISSKEY_BLOCK_MENTIONS_FROM_UNFAMILIAR_REMOTE_USERS の確認
 * (このサーバーの誰にもフォローされていないユーザーのノートを弾く) の対象にするかを返す。
 *
 * 対象は、ローカルのユーザーに通知が行くノート (ローカルのユーザーへのメンション・リプライ・引用) である。
 * 中身のないリノートは対象にしない。通知のスパムに使いにくく、弾くとリノート数と通知が欠けるため。
 */
export function shouldCheckRemoteUserFamiliarity(note: {
	mentionedUsers: { host: string | null }[];
	reply?: { userHost: string | null } | null;
	renote?: { userHost: string | null } | null;
	isPureRenote: boolean;
}): boolean {
	if (note.mentionedUsers.some(u => u.host === null)) return true;
	if (note.reply != null && note.reply.userHost === null) return true;
	if (note.renote != null && note.renote.userHost === null && !note.isPureRenote) return true;
	return false;
}
