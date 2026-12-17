<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!--
	アバターデコレーションを付けたときの、タイムラインでの見え方を確かめるための、見た目だけのダミーのノート。
	本文は灰色の帯で表し、ボタンは押せない。
	余白とアバターの大きさは MkNote.vue の既定と、幅による切り替えに合わせる。
-->

<template>
<article :class="$style.root">
	<MkAvatar :class="$style.avatar" :user="user" :decorations="decorations" forceShowDecoration/>
	<div :class="$style.main">
		<header :class="$style.header">
			<div :class="$style.name"><MkUserName :user="user"/></div>
			<div :class="$style.username"><MkAcct :user="user"/></div>
			<div :class="$style.time"><MkTime :time="time"/></div>
		</header>
		<div :class="$style.body">
			<div v-for="(width, i) in lines" :key="i" :class="$style.line" :style="{ width: `${width}%` }"></div>
		</div>
		<footer :class="$style.footer" aria-hidden="true">
			<i class="ti ti-arrow-back-up"></i>
			<i class="ti ti-repeat"></i>
			<i class="ti ti-plus"></i>
			<i class="ti ti-dots"></i>
		</footer>
	</div>
</article>
</template>

<script lang="ts" setup>
import * as Misskey from 'misskey-js';

defineProps<{
	user: Misskey.entities.User;
	decorations: Omit<Misskey.entities.UserDetailed['avatarDecorations'][number], 'id'>[];
	/** 本文の行の長さ (%)。行の数だけ並べる */
	lines: number[];
}>();

const time = new Date();
</script>

<style lang="scss" module>
/* MkNote.vue と同じく、ノートの外へはみ出したデコレーションは切る */
.root {
	position: relative;
	overflow: clip;
	contain: content;
	display: flex;
	padding: 28px 32px;
	font-size: 1.05em;
	line-height: 1.35;
}

.avatar {
	flex-shrink: 0;
	display: block !important;
	margin: 0 14px 0 0;
	width: 58px;
	height: 58px;
}

.main {
	flex: 1;
	min-width: 0;
}

.header {
	display: flex;
	align-items: baseline;
	white-space: nowrap;
}

.name {
	flex-shrink: 1;
	margin: 0 .5em 0 0;
	overflow: hidden;
	font-weight: bold;
	text-overflow: ellipsis;
}

.username {
	flex-shrink: 9999999;
	margin: 0 .5em 0 0;
	overflow: hidden;
	text-overflow: ellipsis;
}

.time {
	flex-shrink: 0;
	margin-left: auto;
	font-size: 0.9em;
}

.body {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 8px 0 4px;
}

.line {
	height: 0.8em;
	border-radius: 999px;
	background: var(--MI_THEME-fg);
	opacity: 0.12;
}

.footer {
	display: flex;
	gap: 28px;
	margin-top: 6px;
	opacity: 0.7;
}

@container (max-width: 580px) {
	.root {
		font-size: 0.95em;
		padding: 24px 26px;
	}

	.avatar {
		width: 50px;
		height: 50px;
	}
}

@container (max-width: 500px) {
	.root {
		font-size: 0.9em;
		padding: 20px 22px;
	}
}

@container (max-width: 480px) {
	.root {
		padding: 14px 16px;
	}
}

@container (max-width: 450px) {
	.avatar {
		margin: 0 10px 0 0;
		width: 46px;
		height: 46px;
	}
}
</style>
