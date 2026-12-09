/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * チャンネルが連合する設定かどうか。
 * backend の NoteCreateService.doesChannelFederate と同じ allow-list 方式 (未知の値は連合しない側に倒す)
 * にして、将来 federationPolicy に値を足したときに backend/frontend で判定がズレないようにする。
 */
export function isFederatedChannel(channel: { federationPolicy?: 'none' | 'public' } | null | undefined): boolean {
	return channel?.federationPolicy === 'public';
}

/**
 * 連合するチャンネルのハッシュタグに必ず入る目印。
 * backend の misc/channel-federation-hashtag.ts の CHANNEL_FEDERATION_HASHTAG_MARKER と同じ値にする。
 */
export const CHANNEL_FEDERATION_HASHTAG_MARKER = '連合チャンネル_';

/** ハッシュタグ (先頭の「#」はあってもなくてもよい) が、連合するチャンネルの形をしているか */
export function isChannelFederationHashtag(tag: string): boolean {
	return tag.normalize('NFKC').toLowerCase().includes(CHANNEL_FEDERATION_HASHTAG_MARKER);
}

/**
 * 連合するチャンネルのハッシュタグから、チャンネルの名前の候補を作る (目印より後ろの部分)。
 * 目印より後ろが空なら、ハッシュタグをそのまま返す。
 */
export function channelNameFromFederationHashtag(tag: string): string {
	// 目印は正規化した形で探す (isChannelFederationHashtag と同じく、半角カナや全角の「＿」でも見つける)
	const bare = tag.replace(/^#/, '').normalize('NFKC');
	const index = bare.indexOf(CHANNEL_FEDERATION_HASHTAG_MARKER);
	if (index === -1) return bare;
	const name = bare.slice(index + CHANNEL_FEDERATION_HASHTAG_MARKER.length);
	return name === '' ? bare : name;
}

/**
 * お気に入りのチャンネルを、利用者が決めた並び順 (チャンネルの ID の配列) に並べる。
 * 並び順にないチャンネル (あとからお気に入りにしたもの) は、元の順のまま後ろに付ける。
 */
export function sortChannelsByOrder<T extends { id: string }>(channels: T[], order: string[]): T[] {
	const rank = new Map(order.map((id, i) => [id, i]));
	return channels
		.map((channel, i) => ({ channel, key: rank.get(channel.id) ?? order.length + i }))
		.sort((a, b) => a.key - b.key)
		.map(x => x.channel);
}
