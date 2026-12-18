/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { IsNull, Not } from 'typeorm';
import { DI } from '@/di-symbols.js';
import type { ChannelFederationPeerRepository, ChannelsRepository, InstancesRepository } from '@/models/_.js';
import type { MiChannel } from '@/models/Channel.js';
import type Logger from '@/logger.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { LoggerService } from '@/core/LoggerService.js';
import { HttpRequestService } from '@/core/HttpRequestService.js';
import { UtilityService } from '@/core/UtilityService.js';
import { StatusError } from '@/misc/status-error.js';
import { CHANNEL_FEDERATION_PEER_MAX } from '@/core/ChannelFederationPeerService.js';

/** 照会の結果。見つかった (`found`)、ない (`notFound`)、聞けなかった (`unknown`) */
export type ChannelLookupResult =
	| { kind: 'found'; channelId: string }
	| { kind: 'notFound' }
	| { kind: 'unknown' };

type DiscoverableChannel = Pick<MiChannel, 'id' | 'federationPolicy' | 'federationHashtag' | 'isArchived'>;

/**
 * 相手の `channels/show-by-federation-hashtag` の応答を、照会の結果にする。
 * 連合していない (federationPolicy が public でない) チャンネルや、アーカイブされたチャンネルは、ないものとして扱う。
 */
export function parseChannelLookupResponse(body: unknown): ChannelLookupResult {
	if (typeof body !== 'object' || body == null) return { kind: 'notFound' };
	const { id, federationPolicy, isArchived } = body as { id?: unknown; federationPolicy?: unknown; isArchived?: unknown };
	if (typeof id !== 'string') return { kind: 'notFound' };
	if (federationPolicy !== 'public' || isArchived === true) return { kind: 'notFound' };
	return { kind: 'found', channelId: id };
}

/**
 * 連合するチャンネルの仲間のサーバーを、照会で見つける。
 * チャンネル連合を持つ (と見込まれる) サーバーに、同じハッシュタグの連合チャンネルがあるかを聞き、
 * あれば仲間として登録して、相手のチャンネルの ID を覚える (直接配る相手になる)。
 * docs/planning/2026-12-09-チャンネル連合-仲間のサーバーへの配送と取り込み.md §9 段階 4
 */
@Injectable()
export class ChannelFederationDiscoveryService {
	private logger: Logger;

	constructor(
		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		@Inject(DI.channelFederationPeerRepository)
		private channelFederationPeerRepository: ChannelFederationPeerRepository,

		@Inject(DI.instancesRepository)
		private instancesRepository: InstancesRepository,

		private idService: IdService,
		private loggerService: LoggerService,
		private httpRequestService: HttpRequestService,
		private utilityService: UtilityService,
	) {
		this.logger = this.loggerService.getLogger('channel-federation-discovery');
	}

	/**
	 * チャンネルを連合にしたときやハッシュタグを変えたときに呼ぶ。待たずに裏で照会する。
	 */
	@bindThis
	public discoverInBackground(channel: DiscoverableChannel): void {
		this.discover(channel).catch(err => {
			this.logger.warn(`Failed to discover peers of channel ${channel.id}: ${err}`);
		});
	}

	/**
	 * 定期のジョブから呼ぶ。連合するチャンネルすべてについて照会する。
	 */
	@bindThis
	public async discoverAllChannels(): Promise<void> {
		const channels = await this.channelsRepository.find({
			where: {
				federationPolicy: 'public',
				isArchived: false,
				federationHashtag: Not(IsNull()),
			},
			select: { id: true, federationPolicy: true, federationHashtag: true, isArchived: true },
		});
		for (const channel of channels) {
			try {
				await this.discover(channel);
			} catch (err) {
				this.logger.warn(`Failed to discover peers of channel ${channel.id}: ${err}`);
			}
		}
	}

	/**
	 * 1 つのチャンネルについて、候補のサーバーに照会し、仲間の登録を更新する。
	 * - 見つかったサーバーは、仲間に登録して相手のチャンネルの ID を覚える
	 * - なかったサーバーは、相手のチャンネルの ID を消す。自動で登録された仲間で、まだ 1 件も収蔵していなければ外す
	 * - 聞けなかったサーバーは、そのままにする
	 */
	@bindThis
	public async discover(channel: DiscoverableChannel): Promise<void> {
		if (channel.federationPolicy !== 'public' || channel.isArchived || channel.federationHashtag == null) return;
		const hashtag = channel.federationHashtag;

		const peers = await this.channelFederationPeerRepository.findBy({ channelId: channel.id });
		const candidates = new Set([...await this.listMistemsHosts(), ...peers.map(peer => peer.host)]);

		for (const host of candidates) {
			if (this.utilityService.isSelfHost(host)) continue;
			if (!this.utilityService.isFederationAllowedHost(host)) continue;

			const result = await this.lookup(host, hashtag);
			const peer = peers.find(p => p.host === host);

			if (result.kind === 'found') {
				if (peer != null) {
					if (peer.remoteChannelId !== result.channelId) {
						await this.channelFederationPeerRepository.update(peer.id, { remoteChannelId: result.channelId });
					}
				} else if (peers.length < CHANNEL_FEDERATION_PEER_MAX) {
					await this.channelFederationPeerRepository.createQueryBuilder()
						.insert()
						.values({
							id: this.idService.gen(),
							channelId: channel.id,
							host,
							source: 'auto',
							lastSeenAt: null,
							lastPolledAt: null,
							pollCursor: null,
							remoteChannelId: result.channelId,
						})
						.orIgnore()
						.execute();
					this.logger.info(`Found a peer ${host} for channel ${channel.id} (#${hashtag})`);
				}
			} else if (result.kind === 'notFound' && peer != null) {
				if (peer.source === 'auto' && peer.lastSeenAt == null) {
					await this.channelFederationPeerRepository.delete(peer.id);
				} else if (peer.remoteChannelId != null) {
					await this.channelFederationPeerRepository.update(peer.id, { remoteChannelId: null });
				}
			}
		}
	}

	/**
	 * 連合したことのあるサーバーのうち、MISTEMS (版に「MISTEMS」を含む) のものを返す。
	 * 止まっているサーバーとサスペンドしているサーバーは除く。
	 */
	@bindThis
	private async listMistemsHosts(): Promise<string[]> {
		const instances = await this.instancesRepository.createQueryBuilder('instance')
			.select('instance.host')
			.where('instance.softwareVersion ILIKE :marker', { marker: '%MISTEMS%' })
			.andWhere('instance.isNotResponding = FALSE')
			.andWhere('instance.suspensionState = :none', { none: 'none' })
			.getMany();
		return instances.map(instance => instance.host);
	}

	/**
	 * 相手のサーバーに、同じハッシュタグの連合チャンネルがあるかを聞く。
	 */
	@bindThis
	public async lookup(host: string, hashtag: string): Promise<ChannelLookupResult> {
		try {
			const res = await this.httpRequestService.send(`https://${host}/api/channels/show-by-federation-hashtag`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
				body: JSON.stringify({ federationHashtag: hashtag }),
				timeout: 10000,
			});
			return parseChannelLookupResponse(await res.json());
		} catch (err) {
			// チャンネルがない (NO_SUCH_CHANNEL) と、この API を持たないサーバーは、4xx が返る (429 は聞けなかったものとする)
			if (err instanceof StatusError && err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429) {
				return { kind: 'notFound' };
			}
			this.logger.debug(`Failed to look up ${host} for #${hashtag}: ${err}`);
			return { kind: 'unknown' };
		}
	}
}
