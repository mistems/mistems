/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import type Logger from '@/logger.js';
import { bindThis } from '@/decorators.js';
import { ChannelFederationDiscoveryService } from '@/core/ChannelFederationDiscoveryService.js';
import { QueueLoggerService } from '../QueueLoggerService.js';

/**
 * 連合するチャンネルすべてについて、MISTEMS のサーバーに同じハッシュタグのチャンネルがあるかを照会し、仲間の登録を更新する。
 * あとから同じチャンネルを作ったサーバーや、新しく連合し始めたサーバーを拾うための定期のジョブ。
 */
@Injectable()
export class DiscoverChannelFederationPeersProcessorService {
	private logger: Logger;

	constructor(
		private channelFederationDiscoveryService: ChannelFederationDiscoveryService,
		private queueLoggerService: QueueLoggerService,
	) {
		this.logger = this.queueLoggerService.logger.createSubLogger('discover-channel-federation-peers');
	}

	@bindThis
	public async process(): Promise<void> {
		this.logger.info('Discovering channel federation peers...');
		await this.channelFederationDiscoveryService.discoverAllChannels();
		this.logger.succ('Discovered channel federation peers.');
	}
}
