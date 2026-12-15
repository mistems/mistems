/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DI } from '@/di-symbols.js';
import type { AntennasRepository } from '@/models/_.js';
import type { Packed } from '@/misc/json-schema.js';
import type { MiAntenna } from '@/models/Antenna.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { FanoutTimelineService } from '@/core/FanoutTimelineService.js';

@Injectable()
export class AntennaEntityService {
	constructor(
		@Inject(DI.antennasRepository)
		private antennasRepository: AntennasRepository,

		private idService: IdService,
		private fanoutTimelineService: FanoutTimelineService,
	) {
	}

	@bindThis
	public async pack(
		src: MiAntenna['id'] | MiAntenna,
		hint?: {
			latestNoteId?: string | null;
		},
	): Promise<Packed<'Antenna'>> {
		const antenna = typeof src === 'object' ? src : await this.antennasRepository.findOneByOrFail({ id: src });

		const latestNoteId = hint?.latestNoteId !== undefined
			? hint.latestNoteId
			: (await this.fanoutTimelineService.getLatestIds([`antennaTimeline:${antenna.id}`]))[0];

		return {
			id: antenna.id,
			createdAt: this.idService.parse(antenna.id).date.toISOString(),
			name: antenna.name,
			keywords: antenna.keywords,
			excludeKeywords: antenna.excludeKeywords,
			src: antenna.src,
			userListId: antenna.userListId,
			users: antenna.users,
			caseSensitive: antenna.caseSensitive,
			localOnly: antenna.localOnly,
			excludeBots: antenna.excludeBots,
			withReplies: antenna.withReplies,
			withFile: antenna.withFile,
			excludeNotesInSensitiveChannel: antenna.excludeNotesInSensitiveChannel,
			isActive: antenna.isActive,
			// antennas/notes を呼ぶたびに lastUsedAt が更新されるので、最後に読んだ時刻として使う
			hasUnreadNote: latestNoteId != null && this.idService.parse(latestNoteId).date.getTime() > antenna.lastUsedAt.getTime(),
			notify: false, // 後方互換性のため
		};
	}

	@bindThis
	public async packMany(
		antennas: MiAntenna[],
	): Promise<Packed<'Antenna'>[]> {
		const latestNoteIds = await this.fanoutTimelineService.getLatestIds(antennas.map(a => `antennaTimeline:${a.id}` as const));
		return Promise.all(antennas.map((a, i) => this.pack(a, { latestNoteId: latestNoteIds[i] ?? null })));
	}
}
