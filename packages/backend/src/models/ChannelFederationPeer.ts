/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { id } from './util/id.js';
import { MiChannel } from './Channel.js';

export const channelFederationPeerSources = ['auto', 'manual'] as const;
export type ChannelFederationPeerSource = typeof channelFederationPeerSources[number];

/**
 * 連合するチャンネルの「仲間のサーバー」。
 * 同じハッシュタグの連合チャンネルを持つ (と見込まれる) ほかのサーバーで、
 * チャンネルのノートを直接配ったり、ハッシュタグのタイムラインを読みに行ったりする相手。
 */
@Entity('channel_federation_peer')
@Index(['channelId', 'host'], { unique: true })
export class MiChannelFederationPeer {
	@PrimaryColumn(id())
	public id: string;

	@Index()
	@Column({
		...id(),
	})
	public channelId: MiChannel['id'];

	@ManyToOne(() => MiChannel, {
		onDelete: 'CASCADE',
	})
	@JoinColumn()
	public channel: MiChannel | null;

	@Index()
	@Column('varchar', {
		length: 512,
		comment: 'The host of the peer server (punycode, lowercase).',
	})
	public host: string;

	@Column('enum', {
		enum: channelFederationPeerSources,
		comment: 'auto: found by collecting a note with the channel hashtag. manual: added by the channel owner or a moderator.',
	})
	public source: ChannelFederationPeerSource;

	@Column('timestamp with time zone', {
		nullable: true,
		comment: 'When a note from this peer was last collected into the channel.',
	})
	public lastSeenAt: Date | null;

	@Column('timestamp with time zone', {
		nullable: true,
		comment: 'When the hashtag timeline of this peer was last polled.',
	})
	public lastPolledAt: Date | null;

	@Column('varchar', {
		length: 256,
		nullable: true,
		comment: 'The ID (on the peer server) of the newest note read by the last poll.',
	})
	public pollCursor: string | null;

	/**
	 * 照会で確かめた、相手のサーバーの同じハッシュタグの連合チャンネルの ID。
	 * これがある仲間 (チャンネル連合を持つサーバー) と、手で登録した仲間にだけ、ノートを直接配る。
	 */
	@Column('varchar', {
		length: 256,
		nullable: true,
		comment: 'The ID of the federated channel with the same hashtag on the peer server, confirmed by a lookup.',
	})
	public remoteChannelId: string | null;
}
