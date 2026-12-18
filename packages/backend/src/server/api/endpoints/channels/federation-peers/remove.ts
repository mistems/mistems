/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { ChannelsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { RoleService } from '@/core/RoleService.js';
import { ChannelFederationPeerService } from '@/core/ChannelFederationPeerService.js';
import { ApiError } from '../../../error.js';

/**
 * 連合するチャンネルの仲間のサーバーを外す。チャンネルの持ち主とモデレーターだけが使える。
 * 自動で見つけた仲間は、次にそのサーバーのノートを収蔵したときに、また登録される。
 */
export const meta = {
	tags: ['channels'],

	requireCredential: true,

	prohibitMoved: true,

	kind: 'write:channels',

	errors: {
		noSuchChannel: {
			message: 'No such channel.',
			code: 'NO_SUCH_CHANNEL',
			id: '69df37c5-4a60-413e-bf90-f9f6e15efe20',
		},
		accessDenied: {
			message: 'You do not have edit privilege of the channel.',
			code: 'ACCESS_DENIED',
			id: '2b08c0b8-29d6-456f-8723-5f8fbaebab90',
		},
		noSuchPeer: {
			message: 'No such peer.',
			code: 'NO_SUCH_PEER',
			id: '2c418ce3-9310-499c-a04b-94fed1f7b9f7',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		channelId: { type: 'string', format: 'misskey:id' },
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

			const removed = await this.channelFederationPeerService.remove(channel.id, ps.host);
			if (!removed) throw new ApiError(meta.errors.noSuchPeer);
		});
	}
}
