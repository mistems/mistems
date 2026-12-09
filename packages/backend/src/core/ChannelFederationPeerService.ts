/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { IsNull, Not } from 'typeorm';
import { DI } from '@/di-symbols.js';
import type { ChannelFederationPeerRepository, ChannelsRepository, UsersRepository } from '@/models/_.js';
import type { MiChannel } from '@/models/Channel.js';
import type { MiChannelFederationPeer } from '@/models/ChannelFederationPeer.js';
import { IdService } from '@/core/IdService.js';
import { UtilityService } from '@/core/UtilityService.js';
import { bindThis } from '@/decorators.js';
import type { SchemaType } from '@/misc/json-schema.js';
import { MemoryKVCache } from '@/misc/cache.js';

/** 1 つのチャンネルに登録できる仲間のサーバーの数の上限 */
export const CHANNEL_FEDERATION_PEER_MAX = 50;

/** API の応答の型 (channels/federation-peers/*) */
export const packedChannelFederationPeerSchema = {
	type: 'object',
	optional: false, nullable: false,
	properties: {
		host: { type: 'string', optional: false, nullable: false },
		source: { type: 'string', optional: false, nullable: false, enum: ['auto', 'manual'] },
		lastSeenAt: { type: 'string', optional: false, nullable: true, format: 'date-time' },
		lastPolledAt: { type: 'string', optional: false, nullable: true, format: 'date-time' },
		// 照会で確かめた、相手のサーバーの同じハッシュタグの連合チャンネルの ID (チャンネル連合を持たないサーバーでは null)
		remoteChannelId: { type: 'string', optional: false, nullable: true },
	},
} as const;

export type PackedChannelFederationPeer = SchemaType<typeof packedChannelFederationPeerSchema>;

export type ChannelFederationPeerAddResult =
	| { ok: true; peer: MiChannelFederationPeer }
	| { ok: false; reason: 'invalidHost' | 'selfHost' | 'notAllowed' | 'tooMany' };

/**
 * 連合するチャンネルの「仲間のサーバー」を扱う。
 * 仲間のサーバーは、同じハッシュタグの連合チャンネルを持つ (と見込まれる) ほかのサーバーである。
 * docs/planning/2026-12-09-チャンネル連合-仲間のサーバーへの配送と取り込み.md
 */
@Injectable()
export class ChannelFederationPeerService {
	/** 仲間のホストごとの配送先の inbox。ホストの既知のユーザーが増えても大きくは変わらないので、1 時間覚えておく */
	private inboxCache = new MemoryKVCache<string>(1000 * 60 * 60, 10000);

	constructor(
		@Inject(DI.channelFederationPeerRepository)
		private channelFederationPeerRepository: ChannelFederationPeerRepository,

		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		private idService: IdService,
		private utilityService: UtilityService,
	) {
	}

	/**
	 * 入力されたホスト (URL でもよい) を、仲間のサーバーとして保存する形 (punycode、小文字、ポート付き) にする。
	 * ホストとして読めないときは null を返す。
	 */
	@bindThis
	public normalizeHost(input: string): string | null {
		const trimmed = input.trim();
		if (trimmed === '') return null;
		let url: URL;
		try {
			url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
		} catch {
			return null;
		}
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
		if (url.username !== '' || url.password !== '') return null;
		// 「.」を含まないホスト (localhost など) は、連合の相手として扱わない
		if (!url.hostname.includes('.')) return null;
		return this.utilityService.punyHost(url.href);
	}

	@bindThis
	public async list(channelId: MiChannel['id']): Promise<MiChannelFederationPeer[]> {
		return await this.channelFederationPeerRepository.find({
			where: { channelId },
			order: { host: 'ASC' },
		});
	}

	/**
	 * 配送や読みに行く相手として使える仲間のサーバー (ブロックなどで連合できないホストを除く) を返す。
	 */
	@bindThis
	public async listActive(channelId: MiChannel['id']): Promise<MiChannelFederationPeer[]> {
		const peers = await this.list(channelId);
		return peers.filter(peer => this.isAllowedHost(peer.host));
	}

	/**
	 * チャンネルの持ち主やモデレーターが、仲間のサーバーを手で登録する。
	 * 自動で見つけた仲間がすでにあれば、手で登録したものに切り替える (自動の掃除で消えなくなる)。
	 */
	@bindThis
	public async addManual(channelId: MiChannel['id'], input: string): Promise<ChannelFederationPeerAddResult> {
		const host = this.normalizeHost(input);
		if (host == null) return { ok: false, reason: 'invalidHost' };
		if (this.utilityService.isSelfHost(host)) return { ok: false, reason: 'selfHost' };
		if (!this.isAllowedHost(host)) return { ok: false, reason: 'notAllowed' };

		const exist = await this.channelFederationPeerRepository.findOneBy({ channelId, host });
		if (exist != null) {
			if (exist.source !== 'manual') {
				await this.channelFederationPeerRepository.update(exist.id, { source: 'manual' });
				exist.source = 'manual';
			}
			return { ok: true, peer: exist };
		}

		const count = await this.channelFederationPeerRepository.countBy({ channelId });
		if (count >= CHANNEL_FEDERATION_PEER_MAX) return { ok: false, reason: 'tooMany' };

		const peer: MiChannelFederationPeer = {
			id: this.idService.gen(),
			channelId,
			channel: null,
			host,
			source: 'manual',
			lastSeenAt: null,
			lastPolledAt: null,
			pollCursor: null,
			remoteChannelId: null,
		};
		await this.channelFederationPeerRepository.createQueryBuilder()
			.insert()
			.values(peer)
			.orIgnore()
			.execute();

		return { ok: true, peer: await this.channelFederationPeerRepository.findOneByOrFail({ channelId, host }) };
	}

	/**
	 * 仲間のサーバーを外す。外したら true を返す。
	 */
	@bindThis
	public async remove(channelId: MiChannel['id'], input: string): Promise<boolean> {
		const host = this.normalizeHost(input);
		if (host == null) return false;
		const result = await this.channelFederationPeerRepository.delete({ channelId, host });
		return (result.affected ?? 0) > 0;
	}

	/**
	 * ハッシュタグでリモートのノートをチャンネルに収蔵したときに、投稿者のサーバーを仲間として登録する。
	 * すでに登録されていれば、最後に収蔵した日時だけを更新する (手で登録したものは手で登録したもののまま)。
	 */
	@bindThis
	public async touchFromCollectedNote(channelId: MiChannel['id'], userHost: string): Promise<void> {
		const host = this.utilityService.toPuny(userHost);
		if (this.utilityService.isSelfHost(host)) return;
		if (!this.isAllowedHost(host)) return;

		const now = new Date();
		const updated = await this.channelFederationPeerRepository.update({ channelId, host }, { lastSeenAt: now });
		if ((updated.affected ?? 0) > 0) return;

		const count = await this.channelFederationPeerRepository.countBy({ channelId });
		if (count >= CHANNEL_FEDERATION_PEER_MAX) return;

		// 同時に届いたノートで二重に作らないよう、重なったら何もしない
		await this.channelFederationPeerRepository.createQueryBuilder()
			.insert()
			.values({
				id: this.idService.gen(),
				channelId,
				host,
				source: 'auto',
				lastSeenAt: now,
				lastPolledAt: null,
				pollCursor: null,
				remoteChannelId: null,
			})
			.orIgnore()
			.execute();
	}

	/**
	 * ローカルのノートを、チャンネルの仲間のサーバーにも配るときの inbox の一覧を返す。
	 * 連合する (federationPolicy: 'public') チャンネルのノートでなければ、空の配列を返す。
	 * localOnly かどうかや投稿者がローカルかどうかは、呼び出す側で確かめる。
	 */
	@bindThis
	public async getPeerInboxesForNote(note: { channelId: MiChannel['id'] | null }, channel?: Pick<MiChannel, 'id' | 'federationPolicy'> | null): Promise<string[]> {
		if (note.channelId == null) return [];
		const target = (channel != null && channel.id === note.channelId)
			? channel
			: await this.channelsRepository.findOne({ where: { id: note.channelId }, select: { id: true, federationPolicy: true } });
		if (target == null || target.federationPolicy !== 'public') return [];

		// 直接配るのは、照会でチャンネル連合を持つと確かめた仲間と、手で登録した仲間だけにする。
		// チャンネル連合を持たないサーバー (上流の Misskey や Mastodon) に送ると、頼まれていないノートが相手の連合タイムラインに流れ込むため
		const peers = (await this.listActive(target.id)).filter(peer => peer.source === 'manual' || peer.remoteChannelId != null);
		const inboxes = await Promise.all(peers.map(peer => this.resolveInbox(peer.host)));
		return [...new Set(inboxes)];
	}

	/**
	 * 仲間のホストへの配送先の inbox を決める。
	 * そのホストの既知のユーザーの sharedInbox があればそれを、なければ `https://<host>/inbox` を使う
	 * (Misskey と Mastodon の sharedInbox はこの形)。
	 */
	@bindThis
	public async resolveInbox(host: string): Promise<string> {
		const cached = this.inboxCache.get(host);
		if (cached != null) return cached;

		const user = await this.usersRepository.findOne({
			where: { host, sharedInbox: Not(IsNull()) },
			select: { id: true, sharedInbox: true },
		});
		const inbox = user?.sharedInbox ?? `https://${host}/inbox`;
		this.inboxCache.set(host, inbox);
		return inbox;
	}

	@bindThis
	public pack(peer: MiChannelFederationPeer): PackedChannelFederationPeer {
		return {
			host: peer.host,
			source: peer.source,
			lastSeenAt: peer.lastSeenAt?.toISOString() ?? null,
			lastPolledAt: peer.lastPolledAt?.toISOString() ?? null,
			remoteChannelId: peer.remoteChannelId,
		};
	}

	@bindThis
	private isAllowedHost(host: string): boolean {
		return this.utilityService.isFederationAllowedHost(host);
	}
}
