<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- ヘッダーのチャンネル一覧 (お気に入りのチャンネル) の並び替え -->
<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 700px;">
		<div class="_gaps">
			<div :class="$style.caption">{{ i18n.ts._channel.favoritedChannelsOrderDescription }}</div>
			<MkLoading v-if="fetching"/>
			<MkResult v-else-if="items.length === 0" type="empty"/>
			<MkContainer v-else :showHeader="false">
				<MkDraggable
					v-model="items"
					direction="vertical"
					manualDragStart
				>
					<template #default="{ item, dragStart }">
						<div :class="$style.item">
							<button class="_button" :class="$style.handle" tabindex="-1" aria-hidden="true" :draggable="true" @dragstart.stop="dragStart"><i class="ti ti-menu"></i></button>
							<div :class="$style.colorBar" :style="{ background: item.color }"></div>
							<i v-if="isFederatedChannel(item)" class="ti ti-whirl ti-fw" :class="$style.icon"></i>
							<span :class="$style.name">{{ item.name }}</span>
							<button v-tooltip="i18n.ts._channel.favoritedChannelsOrderMoveUp" class="_button" :class="$style.move" :disabled="items[0].id === item.id" :aria-label="i18n.ts._channel.favoritedChannelsOrderMoveUp" @click="move(item.id, -1)"><i class="ti ti-arrow-up"></i></button>
							<button v-tooltip="i18n.ts._channel.favoritedChannelsOrderMoveDown" class="_button" :class="$style.move" :disabled="items[items.length - 1].id === item.id" :aria-label="i18n.ts._channel.favoritedChannelsOrderMoveDown" @click="move(item.id, 1)"><i class="ti ti-arrow-down"></i></button>
						</div>
					</template>
				</MkDraggable>
			</MkContainer>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import MkContainer from '@/components/MkContainer.vue';
import MkDraggable from '@/components/MkDraggable.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import { favoritedChannelsCache } from '@/cache.js';
import { isFederatedChannel, sortChannelsByOrder } from '@/utility/channel.js';

const items = ref<Misskey.entities.Channel[]>([]);
const fetching = ref(true);

favoritedChannelsCache.fetch().then(channels => {
	items.value = sortChannelsByOrder(channels, prefer.s.favoritedChannelsOrder);
	fetching.value = false;
});

// 並べ替えたら、その場で保存する (読み込んで並べた直後は保存しない)
watch(items, () => {
	if (fetching.value) return;
	prefer.commit('favoritedChannelsOrder', items.value.map(channel => channel.id));
});

function move(id: string, delta: number) {
	const from = items.value.findIndex(channel => channel.id === id);
	const to = from + delta;
	if (from < 0 || to < 0 || to >= items.value.length) return;
	const next = [...items.value];
	const [moved] = next.splice(from, 1);
	next.splice(to, 0, moved);
	items.value = next;
}

definePage(() => ({
	title: i18n.ts._channel.favoritedChannelsOrder,
	icon: 'ti ti-arrows-sort',
}));
</script>

<style lang="scss" module>
.caption {
	font-size: 0.85em;
	opacity: 0.7;
}

.item {
	position: relative;
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 8px;

	& + & {
		border-top: solid 0.5px var(--MI_THEME-divider);
	}
}

.handle {
	cursor: move;
	width: 32px;
	height: 32px;
	flex-shrink: 0;
	opacity: 0.5;
}

.colorBar {
	align-self: stretch;
	width: 4px;
	flex-shrink: 0;
	border-radius: 999px;
}

.icon {
	flex-shrink: 0;
	opacity: 0.7;
}

.name {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.move {
	width: 32px;
	height: 32px;
	flex-shrink: 0;
	opacity: 0.7;

	&:disabled {
		opacity: 0.2;
	}
}
</style>
