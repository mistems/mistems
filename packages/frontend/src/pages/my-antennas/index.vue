<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 700px;">
		<div>
			<MkResult v-if="antennas.length === 0" type="empty"/>

			<MkButton type="routerLink" to="/my/antennas/create" primary :class="$style.add"><i class="ti ti-plus"></i> {{ i18n.ts.add }}</MkButton>

			<div v-if="antennas.length > 0" class="_gaps">
				<div v-for="antenna in antennas" :key="antenna.id" :class="$style.item">
					<MkA :class="$style.antenna" :to="`/timeline/antenna/${antenna.id}`">
						<div :class="$style.name">
							{{ antenna.name }}
							<span v-if="!antenna.isActive" :class="$style.inactive">{{ i18n.ts.antennaInactive }}</span>
							<span v-if="antenna.hasUnreadNote" :class="$style.srOnly">{{ i18n.ts.unread }}</span>
						</div>
						<div v-if="!antenna.isActive" :class="$style.inactiveDescription">{{ i18n.ts.antennaInactiveDescription }}</div>
					</MkA>
					<div v-if="antenna.hasUnreadNote" :class="$style.indicator"></div>
				</div>
			</div>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { onActivated, computed } from 'vue';
import MkButton from '@/components/MkButton.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { antennasCache } from '@/cache.js';

const antennas = computed(() => antennasCache.value.value ?? []);

function _fetch_() {
	antennasCache.fetch();
}

const headerActions = computed(() => [{
	asFullButton: true,
	icon: 'ti ti-refresh',
	text: i18n.ts.reload,
	handler: () => {
		antennasCache.delete();
		_fetch_();
	},
}]);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.manageAntennas,
	icon: 'ti ti-antenna',
}));

onActivated(() => {
	// 未読の印と休止の状態を最新にするため、表示するたびに取り直す
	antennasCache.delete();
	_fetch_();
});
</script>

<style lang="scss" module>
.add {
	margin: 0 auto 16px auto;
}

.item {
	position: relative;
}

.antenna {
	display: block;
	padding: 16px;
	border: solid 1px var(--MI_THEME-divider);
	border-radius: 6px;

	&:hover {
		border: solid 1px var(--MI_THEME-accent);
		text-decoration: none;
	}
}

.name {
	font-weight: bold;
}

.inactive {
	margin-left: 8px;
	padding: 2px 6px;
	border-radius: 999px;
	font-size: 0.8em;
	font-weight: normal;
	background: var(--MI_THEME-buttonBg);
	opacity: 0.8;
}

.inactiveDescription {
	margin-top: 4px;
	font-size: 0.85em;
	opacity: 0.7;
}

.srOnly {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip-path: inset(50%);
	white-space: nowrap;
}

.indicator {
	position: absolute;
	top: 0;
	right: 0;
	transform: translate(25%, -25%);
	background-color: var(--MI_THEME-accent);
	border: solid var(--MI_THEME-bg) 4px;
	border-radius: 100%;
	width: 1.5rem;
	height: 1.5rem;
	aspect-ratio: 1 / 1;
	pointer-events: none;
}
</style>
