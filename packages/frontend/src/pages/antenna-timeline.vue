<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 800px;">
		<div :class="$style.tl">
			<MkStreamingNotesTimeline
				ref="tlEl" :key="antennaId"
				src="antenna"
				:antenna="antennaId"
				:sound="true"
			/>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, watch, ref, useTemplateRef, provide, onActivated } from 'vue';
import * as Misskey from 'misskey-js';
import type { MenuItem } from '@/types/menu.js';
import MkStreamingNotesTimeline from '@/components/MkStreamingNotesTimeline.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { definePage } from '@/page.js';
import { i18n } from '@/i18n.js';
import { useRouter } from '@/router.js';
import { antennasCache } from '@/cache.js';

const router = useRouter();

const props = defineProps<{
	antennaId: string;
}>();

const antenna = ref<Misskey.entities.Antenna | null>(null);
const tlEl = useTemplateRef('tlEl');

provide('currentAntenna', antenna);

function settings() {
	router.push('/my/antennas/:antennaId', {
		params: {
			antennaId: props.antennaId,
		},
	});
}

async function chooseAntenna(ev: PointerEvent): Promise<void> {
	// 未読の印は、リロードしたときかキャッシュが切れたときに取り直す。開いたアンテナの印は、開いたときに手元で消す
	const antennas = await antennasCache.fetch();
	const items: (MenuItem | undefined)[] = [
		...antennas.map(x => ({
			text: x.name,
			caption: x.isActive ? null : i18n.ts.antennaInactive,
			indicate: x.hasUnreadNote,
			action: () => {
				router.push('/timeline/antenna/:antennaId', {
					params: {
						antennaId: x.id,
					},
				});
			},
		})),
		(antennas.length === 0 ? undefined : { type: 'divider' }),
		{
			icon: 'ti ti-plus',
			text: i18n.ts.createNew,
			action: () => {
				router.push('/my/antennas');
			},
		},
	];
	os.popupMenu(items.filter(i => i != null), ev.currentTarget ?? ev.target);
}

// 開いたアンテナの未読の印を、手元の一覧で消す (アンテナのノートを取得すると、サーバーでも既読と休止の解除になる)。
// 開いている間に届いたノートの印は、リロードしたときにサーバーの判定で出る
function markAsReadInCache(antennaId: string) {
	const cached = antennasCache.value.value;
	if (cached == null) return;
	antennasCache.set(cached.map(x => x.id === antennaId ? { ...x, hasUnreadNote: false, isActive: true } : x));
}

watch(() => props.antennaId, async () => {
	markAsReadInCache(props.antennaId);
	antenna.value = await misskeyApi('antennas/show', {
		antennaId: props.antennaId,
	});
}, { immediate: true });

// 残しておいたページを開き直したときも消す
onActivated(() => {
	markAsReadInCache(props.antennaId);
});

const headerActions = computed(() => antenna.value ? [{
	icon: 'ti ti-switch-horizontal',
	text: i18n.ts.selectAntenna,
	handler: chooseAntenna,
}, {
	icon: 'ti ti-settings',
	text: i18n.ts.settings,
	handler: settings,
}] : []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: antenna.value ? antenna.value.name : i18n.ts.antennas,
	icon: 'ti ti-antenna',
}));
</script>

<style lang="scss" module>
.tl {
	background: var(--MI_THEME-bg);
	border-radius: var(--MI-radius);
	overflow: clip;
}
</style>
