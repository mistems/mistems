<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- 連合するチャンネルに、連合でノートが届いたことのあるほかのサーバーの一覧 -->
<template>
<MkFoldableSection>
	<template #header><i class="ti ti-whirl ti-fw" style="margin-right: 0.5em;"></i>{{ i18n.ts._channel.federationPeers }}</template>
	<div class="_gaps_s">
		<div :class="$style.caption">{{ i18n.ts._channel.federationPeersDescription }}</div>
		<MkLoading v-if="fetching"/>
		<div v-else-if="failed" :class="$style.empty">{{ i18n.ts.somethingHappened }}</div>
		<div v-else-if="peers.length === 0" :class="$style.empty">{{ i18n.ts._channel.federationPeersEmpty }}</div>
		<div v-else class="_panel" :class="$style.list">
			<MkA v-for="peer in peers" :key="peer.host" :class="$style.item" :to="`/instance-info/${peer.host}`">
				<i class="ti ti-server ti-fw"></i>
				<span :class="$style.host">{{ peer.host }}</span>
				<MkTime v-if="peer.lastSeenAt" :time="peer.lastSeenAt" :class="$style.time"/>
			</MkA>
		</div>
		<div :class="$style.caption">{{ i18n.ts._channel.federationPeersLookupHint }}</div>
	</div>
</MkFoldableSection>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import MkFoldableSection from '@/components/MkFoldableSection.vue';
import { misskeyApi } from '@/utility/misskey-api.js';
import { i18n } from '@/i18n.js';

const props = defineProps<{
	channelId: string;
}>();

const peers = ref<Misskey.entities.ChannelsFederationPeersListResponse>([]);
const fetching = ref(true);
const failed = ref(false);

watch(() => props.channelId, async (channelId) => {
	fetching.value = true;
	failed.value = false;
	try {
		const list = await misskeyApi('channels/federation-peers/list', { channelId });
		// 待っている間にほかのチャンネルへ切り替わったら、古い結果で上書きしない
		if (channelId !== props.channelId) return;
		// 照会で見つけただけで、まだノートが届いていないサーバーは出さない
		peers.value = list
			.filter(peer => peer.lastSeenAt != null)
			.sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''));
		fetching.value = false;
	} catch {
		if (channelId !== props.channelId) return;
		peers.value = [];
		failed.value = true;
		fetching.value = false;
	}
}, { immediate: true });
</script>

<style lang="scss" module>
.caption {
	font-size: 0.85em;
	opacity: 0.7;
}

.empty {
	font-size: 0.9em;
	opacity: 0.7;
}

.list {
	overflow: clip;
}

.item {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 10px 16px;

	&:hover {
		text-decoration: none;
		background: var(--MI_THEME-panelHighlight);
	}

	& + & {
		border-top: solid 0.5px var(--MI_THEME-divider);
	}
}

.host {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.time {
	flex-shrink: 0;
	font-size: 0.85em;
	opacity: 0.7;
}
</style>
