/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import type Logger from '@/logger.js';
import { bindThis } from '@/decorators.js';
import { ChannelFederationPollService } from '@/core/ChannelFederationPollService.js';
import { QueueLoggerService } from '../QueueLoggerService.js';

/**
 * 最近ノートのあった連合するチャンネルについて、仲間のサーバーのハッシュタグのタイムラインを読みに行く。
 * だれもチャンネルを開いていなくても、取りこぼしに追いつくための定期のジョブ。
 */
@Injectable()
export class PollChannelFederationPeersProcessorService {
	private logger: Logger;

	constructor(
		private channelFederationPollService: ChannelFederationPollService,
		private queueLoggerService: QueueLoggerService,
	) {
		this.logger = this.queueLoggerService.logger.createSubLogger('poll-channel-federation-peers');
	}

	@bindThis
	public async process(): Promise<void> {
		this.logger.info('Polling channel federation peers...');
		await this.channelFederationPollService.pollActiveChannels();
		this.logger.succ('Polled channel federation peers.');
	}
}
