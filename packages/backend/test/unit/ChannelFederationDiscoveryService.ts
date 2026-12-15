/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { parseChannelLookupResponse } from '@/core/ChannelFederationDiscoveryService.js';

describe('ChannelFederationDiscoveryService', () => {
	describe('parseChannelLookupResponse', () => {
		test('連合していてアーカイブされていないチャンネルなら、見つかったものとする', () => {
			expect(parseChannelLookupResponse({ id: 'abc', federationPolicy: 'public', isArchived: false }))
				.toEqual({ kind: 'found', channelId: 'abc' });
		});

		test('連合をやめたチャンネルとアーカイブされたチャンネルは、ないものとする', () => {
			expect(parseChannelLookupResponse({ id: 'abc', federationPolicy: 'none', isArchived: false })).toEqual({ kind: 'notFound' });
			expect(parseChannelLookupResponse({ id: 'abc', federationPolicy: 'public', isArchived: true })).toEqual({ kind: 'notFound' });
		});

		test('チャンネルの形でない応答は、ないものとする', () => {
			expect(parseChannelLookupResponse(null)).toEqual({ kind: 'notFound' });
			expect(parseChannelLookupResponse([])).toEqual({ kind: 'notFound' });
			expect(parseChannelLookupResponse({ error: { code: 'NO_SUCH_CHANNEL' } })).toEqual({ kind: 'notFound' });
		});
	});
});
