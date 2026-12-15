/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { IsNull, LessThan, MoreThan, Not } from 'typeorm';
import { DI } from '@/di-symbols.js';
import type { ChannelFederationPeerRepository, ChannelsRepository } from '@/models/_.js';
import type { MiChannel } from '@/models/Channel.js';
import type { MiChannelFederationPeer } from '@/models/ChannelFederationPeer.js';
import type Logger from '@/logger.js';
import { bindThis } from '@/decorators.js';
import { LoggerService } from '@/core/LoggerService.js';
import { HttpRequestService } from '@/core/HttpRequestService.js';
import { FederatedInstanceService } from '@/core/FederatedInstanceService.js';
import { ChannelFederationPeerService } from '@/core/ChannelFederationPeerService.js';
import { ApNoteService } from '@/core/activitypub/models/ApNoteService.js';
import { ApResolverService } from '@/core/activitypub/ApResolverService.js';

/** 1 回に読むノートの数 */
const POLL_LIMIT = 30;
/** チャンネルのタイムラインが開かれたときに、同じ仲間をもう一度読みに行くまでの間隔 */
const POLL_INTERVAL_ON_VIEW = 1000 * 60 * 5;
/** 定期のジョブで読みに行くチャンネル (最後のノートからこの期間内のもの) */
const POLL_ACTIVE_CHANNEL_WINDOW = 1000 * 60 * 60 * 24 * 7;
/** 自動で見つけた仲間を、最後に収蔵してからこの期間で外す */
const AUTO_PEER_EXPIRATION = 1000 * 60 * 60 * 24 * 90;
/** 同じ仲間を同時に読みに行かないためのロックの長さ (秒) */
const POLL_LOCK_SECONDS = 60 * 5;

/** Mastodon の API (`/api/v1/timelines/tag/:tag`) で読むソフトウェア */
const MASTODON_API_SOFTWARE = new Set(['mastodon', 'fedibird', 'hometown', 'kmyblue', 'glitch-soc', 'pleroma', 'akkoma']);
/** Misskey の API (`/api/notes/search-by-tag`) で読むソフトウェア。ソフトウェアがまだ分からないときも、この形で試す */
const MISSKEY_API_SOFTWARE = new Set(['misskey', 'cherrypick', 'sharkey', 'foundkey', 'meisskey']);

type PollKind = 'misskey' | 'mastodon';

/** 相手の API の応答から取り出した、ノートの ID (相手のサーバーでのもの) と AP の URI */
export type PolledNoteRef = { id: string; uri: string };

/**
 * ID の大小を比べる。Misskey の ID は同じ長さの文字列で、辞書順が時間順になる。
 * Mastodon の ID は数字の文字列なので、長いほうが大きい。
 */
export function compareRemoteIds(a: string, b: string): number {
	if (a.length !== b.length) return a.length - b.length;
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Misskey の `notes/search-by-tag` の応答から、相手のサーバーのローカルのノートを取り出す。
 * ほかのサーバーのノート (`user.host` があるもの) は、そのサーバーから取るので除く。
 */
export function extractMisskeyNoteRefs(host: string, body: unknown): PolledNoteRef[] {
	if (!Array.isArray(body)) return [];
	const refs: PolledNoteRef[] = [];
	for (const note of body) {
		if (typeof note !== 'object' || note == null) continue;
		const { id, uri, user } = note as { id?: unknown; uri?: unknown; user?: { host?: unknown } };
		if (typeof id !== 'string') continue;
		if (user?.host != null) continue;
		refs.push({ id, uri: typeof uri === 'string' ? uri : `https://${host}/notes/${id}` });
	}
	return refs;
}

/**
 * Mastodon の `timelines/tag` の応答から、ノートを取り出す (`local=true` で読むので、相手のローカルのものだけになる)。
 */
export function extractMastodonNoteRefs(body: unknown): PolledNoteRef[] {
	if (!Array.isArray(body)) return [];
	const refs: PolledNoteRef[] = [];
	for (const status of body) {
		if (typeof status !== 'object' || status == null) continue;
		const { id, uri } = status as { id?: unknown; uri?: unknown };
		if (typeof id !== 'string' || typeof uri !== 'string') continue;
		refs.push({ id, uri });
	}
	return refs;
}

/**
 * 連合するチャンネルの仲間のサーバーの、ハッシュタグのタイムラインを読みに行き、手元にないノートを取り込む (B 案)。
 * 取り込んだノートは NoteCreateService を通るので、ハッシュタグでチャンネルに収蔵される。
 * docs/planning/2026-12-09-チャンネル連合-仲間のサーバーへの配送と取り込み.md §4
 */
@Injectable()
export class ChannelFederationPollService {
	private logger: Logger;

	constructor(
		@Inject(DI.redis)
		private redisClient: Redis.Redis,

		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		@Inject(DI.channelFederationPeerRepository)
		private channelFederationPeerRepository: ChannelFederationPeerRepository,

		private loggerService: LoggerService,
		private httpRequestService: HttpRequestService,
		private federatedInstanceService: FederatedInstanceService,
		private channelFederationPeerService: ChannelFederationPeerService,
		private apNoteService: ApNoteService,
		private apResolverService: ApResolverService,
	) {
		this.logger = this.loggerService.getLogger('channel-federation-poll');
	}

	/**
	 * チャンネルのタイムラインが開かれたときに呼ぶ。前回から 5 分たった仲間を、待たずに裏で読みに行く。
	 */
	@bindThis
	public pollChannelOnView(channel: Pick<MiChannel, 'id' | 'federationPolicy' | 'federationHashtag' | 'isArchived'>): void {
		if (!this.isPollable(channel)) return;
		(async () => {
			const peers = await this.channelFederationPeerService.listActive(channel.id);
			const threshold = Date.now() - POLL_INTERVAL_ON_VIEW;
			for (const peer of peers) {
				if (peer.lastPolledAt != null && peer.lastPolledAt.getTime() > threshold) continue;
				await this.pollPeerWithLock(channel, peer);
			}
		})().catch(err => {
			this.logger.warn(`Failed to poll peers of channel ${channel.id}: ${err}`);
		});
	}

	/**
	 * 定期のジョブから呼ぶ。最近ノートのあった連合するチャンネルの仲間を、順に読みに行く。
	 * あわせて、長く収蔵のない自動の仲間を外す。
	 */
	@bindThis
	public async pollActiveChannels(): Promise<void> {
		await this.channelFederationPeerRepository.delete({
			source: 'auto',
			lastSeenAt: LessThan(new Date(Date.now() - AUTO_PEER_EXPIRATION)),
		});

		const channels = await this.channelsRepository.find({
			where: {
				federationPolicy: 'public',
				isArchived: false,
				federationHashtag: Not(IsNull()),
				lastNotedAt: MoreThan(new Date(Date.now() - POLL_ACTIVE_CHANNEL_WINDOW)),
			},
			select: { id: true, federationPolicy: true, federationHashtag: true, isArchived: true },
		});

		for (const channel of channels) {
			const peers = await this.channelFederationPeerService.listActive(channel.id);
			for (const peer of peers) {
				try {
					await this.pollPeerWithLock(channel, peer);
				} catch (err) {
					this.logger.warn(`Failed to poll ${peer.host} for channel ${channel.id}: ${err}`);
				}
			}
		}
	}

	@bindThis
	private isPollable(channel: Pick<MiChannel, 'federationPolicy' | 'federationHashtag' | 'isArchived'>): channel is Pick<MiChannel, 'federationPolicy' | 'isArchived'> & { federationHashtag: string } {
		return channel.federationPolicy === 'public' && !channel.isArchived && channel.federationHashtag != null;
	}

	@bindThis
	private async pollPeerWithLock(channel: Pick<MiChannel, 'id' | 'federationPolicy' | 'federationHashtag' | 'isArchived'>, peer: MiChannelFederationPeer): Promise<void> {
		if (!this.isPollable(channel)) return;
		const lockKey = `channelFederationPoll:${channel.id}:${peer.host}`;
		const locked = await this.redisClient.set(lockKey, '1', 'EX', POLL_LOCK_SECONDS, 'NX');
		if (locked == null) return;
		try {
			await this.pollPeer(channel.federationHashtag, peer);
		} finally {
			await this.redisClient.del(lockKey);
		}
	}

	/**
	 * 仲間 1 つのハッシュタグのタイムラインを、前回の続きから読んで取り込む。取り込んだ数を返す。
	 */
	@bindThis
	public async pollPeer(hashtag: string, peer: MiChannelFederationPeer): Promise<number> {
		const kind = await this.getPollKind(peer.host);
		// 読めない相手でも、もう一度すぐに試さないよう、読みに行った日時は残す
		if (kind == null) {
			await this.channelFederationPeerRepository.update(peer.id, { lastPolledAt: new Date() });
			return 0;
		}

		const refs = kind === 'mastodon'
			? extractMastodonNoteRefs(await this.fetchMastodon(peer.host, hashtag, peer.pollCursor))
			: extractMisskeyNoteRefs(peer.host, await this.fetchMisskey(peer.host, hashtag, peer.pollCursor));

		let imported = 0;
		const resolver = await this.apResolverService.createResolver();
		for (const ref of refs) {
			try {
				if (await this.apNoteService.fetchNote(ref.uri) != null) continue;
				const note = await this.apNoteService.resolveNote(ref.uri, { resolver });
				if (note != null) imported++;
			} catch (err) {
				this.logger.debug(`Failed to import ${ref.uri}: ${err}`);
			}
		}

		const cursor = this.maxId(peer.pollCursor, refs.map(ref => ref.id));
		await this.channelFederationPeerRepository.update(peer.id, { lastPolledAt: new Date(), pollCursor: cursor });

		if (imported > 0) this.logger.info(`Imported ${imported} notes from ${peer.host} (#${hashtag})`);
		return imported;
	}

	@bindThis
	private maxId(current: string | null, ids: string[]): string | null {
		let max = current;
		for (const id of ids) {
			if (max == null || compareRemoteIds(id, max) > 0) max = id;
		}
		return max;
	}

	@bindThis
	private async getPollKind(host: string): Promise<PollKind | null> {
		const instance = await this.federatedInstanceService.fetch(host);
		if (instance != null && instance.suspensionState !== 'none') return null;
		const software = instance?.softwareName?.toLowerCase() ?? null;
		if (software == null || MISSKEY_API_SOFTWARE.has(software)) return 'misskey';
		if (MASTODON_API_SOFTWARE.has(software)) return 'mastodon';
		return null;
	}

	@bindThis
	private async fetchMisskey(host: string, hashtag: string, cursor: string | null): Promise<unknown> {
		const res = await this.httpRequestService.send(`https://${host}/api/notes/search-by-tag`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({
				tag: hashtag,
				limit: POLL_LIMIT,
				...(cursor != null ? { sinceId: cursor } : {}),
			}),
			timeout: 10000,
		});
		return await res.json();
	}

	@bindThis
	private async fetchMastodon(host: string, hashtag: string, cursor: string | null): Promise<unknown> {
		const params = new URLSearchParams({ local: 'true', limit: String(POLL_LIMIT) });
		if (cursor != null) params.set('min_id', cursor);
		const res = await this.httpRequestService.send(`https://${host}/api/v1/timelines/tag/${encodeURIComponent(hashtag)}?${params.toString()}`, {
			method: 'GET',
			headers: { Accept: 'application/json' },
			timeout: 10000,
		});
		return await res.json();
	}
}
