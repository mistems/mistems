/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { ChannelsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { ChannelFederationPeerService, packedChannelFederationPeerSchema } from '@/core/ChannelFederationPeerService.js';
import { ApiError } from '../../../error.js';

/**
 * 連合するチャンネルの仲間のサーバー (同じハッシュタグの連合チャンネルを持つほかのサーバー) を返す。
 */
export const meta = {
	tags: ['channels'],

	requireCredential: false,

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: packedChannelFederationPeerSchema,
	},

	errors: {
		noSuchChannel: {
			message: 'No such channel.',
			code: 'NO_SUCH_CHANNEL',
			id: '025cc93e-5230-499f-bab5-2eb8bb2148af',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		channelId: { type: 'string', format: 'misskey:id' },
	},
	required: ['channelId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		private channelFederationPeerService: ChannelFederationPeerService,
	) {
		super(meta, paramDef, async (ps) => {
			const exists = await this.channelsRepository.existsBy({ id: ps.channelId });
			if (!exists) throw new ApiError(meta.errors.noSuchChannel);

			const peers = await this.channelFederationPeerService.list(ps.channelId);
			return peers.map(peer => this.channelFederationPeerService.pack(peer));
		});
	}
}
