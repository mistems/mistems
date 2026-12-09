/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { ChannelsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { RoleService } from '@/core/RoleService.js';
import { ChannelFederationPeerService, packedChannelFederationPeerSchema } from '@/core/ChannelFederationPeerService.js';
import { ApiError } from '../../../error.js';

/**
 * 連合するチャンネルに、仲間のサーバーを手で登録する。チャンネルの持ち主とモデレーターだけが使える。
 * すでに自動で登録されていれば、手で登録したものに切り替える。
 */
export const meta = {
	tags: ['channels'],

	requireCredential: true,

	prohibitMoved: true,

	kind: 'write:channels',

	res: packedChannelFederationPeerSchema,

	errors: {
		noSuchChannel: {
			message: 'No such channel.',
			code: 'NO_SUCH_CHANNEL',
			id: 'df290b6b-8008-4715-b037-15c685bde3be',
		},
		accessDenied: {
			message: 'You do not have edit privilege of the channel.',
			code: 'ACCESS_DENIED',
			id: '02bd81af-262c-42f0-860a-5842eb609fe7',
		},
		channelNotFederated: {
			message: 'This channel is not federated.',
			code: 'CHANNEL_NOT_FEDERATED',
			id: '4c261a7a-7af7-4bc0-8a26-7fb372dd6bf3',
		},
		invalidHost: {
			message: 'The host is invalid.',
			code: 'INVALID_HOST',
			id: '87b1025c-6a9b-4ee3-bac1-883bc3a0f328',
		},
		selfHost: {
			message: 'This server cannot be a peer of its own channel.',
			code: 'SELF_HOST',
			id: '92866de0-2c9f-4194-85e9-cb93df082442',
		},
		hostNotAllowed: {
			message: 'Federation with the host is not allowed.',
			code: 'HOST_NOT_ALLOWED',
			id: '3389708c-3cd8-4a76-aeb2-b86c19451abb',
		},
		tooManyPeers: {
			message: 'This channel has too many peers.',
			code: 'TOO_MANY_PEERS',
			id: 'ee8080c9-9a6f-4cf4-b9b4-e3f5b8c0f3b3',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		channelId: { type: 'string', format: 'misskey:id' },
		// ホスト名。URL (https://example.com/...) を渡してもよい
		host: { type: 'string', minLength: 1, maxLength: 512 },
	},
	required: ['channelId', 'host'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		private roleService: RoleService,
		private channelFederationPeerService: ChannelFederationPeerService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const channel = await this.channelsRepository.findOneBy({ id: ps.channelId });
			if (channel == null) throw new ApiError(meta.errors.noSuchChannel);

			if (channel.userId !== me.id && !await this.roleService.isModerator(me)) {
				throw new ApiError(meta.errors.accessDenied);
			}

			if (channel.federationPolicy === 'none') throw new ApiError(meta.errors.channelNotFederated);

			const result = await this.channelFederationPeerService.addManual(channel.id, ps.host);
			if (!result.ok) {
				switch (result.reason) {
					case 'invalidHost': throw new ApiError(meta.errors.invalidHost);
					case 'selfHost': throw new ApiError(meta.errors.selfHost);
					case 'notAllowed': throw new ApiError(meta.errors.hostNotAllowed);
					case 'tooMany': throw new ApiError(meta.errors.tooManyPeers);
				}
			}

			return this.channelFederationPeerService.pack(result.peer);
		});
	}
}
