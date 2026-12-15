<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!--
	手元の画像をドラッグアンドドロップかボタンで選び、その場で表示するための持ち込み口。
	選んだファイルはアップロードせず、URL.createObjectURL の URL を v-model に入れる。
	この部品が作った URL は、別のファイルに替えたときと、部品が外れたときに解放する。
-->

<template>
<div
	:class="[$style.root, { [$style.large]: large, [$style.dragging]: dragging }]"
	@dragover.prevent="onDragover"
	@dragleave="onDragleave"
	@drop.prevent="onDrop"
>
	<i class="ti ti-photo-up" :class="$style.icon"></i>
	<div :class="$style.body">
		<div :class="$style.text">{{ i18n.ts._imagePreview.dropHere }}</div>
		<div v-if="modelValue" :class="$style.name">{{ modelValue.name }}</div>
	</div>
	<MkButton small rounded :class="$style.button" @click="openFilePicker"><i class="ti ti-upload"></i> {{ i18n.ts.selectFile }}</MkButton>
	<input
		ref="inputEl"
		type="file"
		accept="image/*"
		:class="$style.input"
		:aria-label="i18n.ts.selectFile"
		tabindex="-1"
		@change="onInputChange"
	/>
</div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, ref, useTemplateRef } from 'vue';
import MkButton from '@/components/MkButton.vue';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';

export type LocalImage = {
	/** 表示に使う画像の URL。手元のファイルなら blob: の URL */
	url: string;
	/** 画像のファイル名 */
	name: string;
};

defineProps<{
	/** 表示する画像がまだないときに、枠を大きく表示する */
	large?: boolean;
}>();

const modelValue = defineModel<LocalImage | null>({ required: true });

const inputEl = useTemplateRef('inputEl');
const dragging = ref(false);
/** この部品が作った blob: の URL。最後の 1 つだけを持つ */
let createdUrl: string | null = null;

function revokeCreatedUrl() {
	if (createdUrl != null) {
		URL.revokeObjectURL(createdUrl);
		createdUrl = null;
	}
}

function setFile(file: File) {
	if (!file.type.startsWith('image/')) {
		os.toast(i18n.ts._imagePreview.notImage);
		return;
	}
	revokeCreatedUrl();
	createdUrl = URL.createObjectURL(file);
	modelValue.value = { url: createdUrl, name: file.name };
}

function onDragover(ev: DragEvent) {
	if (ev.dataTransfer == null || !ev.dataTransfer.types.includes('Files')) return;
	ev.dataTransfer.dropEffect = 'copy';
	dragging.value = true;
}

// 枠の中の子要素へ移ったときも dragleave が起きるので、枠の外へ出たときだけ強調を消す
function onDragleave(ev: DragEvent) {
	const root = ev.currentTarget as HTMLElement;
	if (ev.relatedTarget instanceof Node && root.contains(ev.relatedTarget)) return;
	dragging.value = false;
}

function onDrop(ev: DragEvent) {
	dragging.value = false;
	const file = ev.dataTransfer?.files[0];
	if (file == null) return;
	setFile(file);
}

function openFilePicker() {
	inputEl.value?.click();
}

function onInputChange() {
	const file = inputEl.value?.files?.[0];
	if (file != null) setFile(file);
	// 同じファイルを選び直しても change が起きるように空にしておく
	if (inputEl.value) inputEl.value.value = '';
}

onBeforeUnmount(() => {
	revokeCreatedUrl();
});
</script>

<style lang="scss" module>
.root {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	padding: 10px 14px;
	border: dashed 2px var(--MI_THEME-divider);
	border-radius: var(--MI-radius);
	transition: border-color 0.1s, background 0.1s;
}

.large {
	flex-direction: column;
	justify-content: center;
	gap: 14px;
	min-height: 220px;
	padding: 24px;
	text-align: center;

	.icon {
		font-size: 2.5em;
	}

	.body {
		flex: none;
	}

	.button {
		margin-left: 0;
	}
}

.dragging {
	border-color: var(--MI_THEME-accent);
	background: var(--MI_THEME-accentedBg);
}

.icon {
	font-size: 1.5em;
	opacity: 0.7;
}

/* 狭いときは、文言を細かく折り返さずにボタンを次の行へ回す */
.body {
	flex: 1 1 180px;
	min-width: 0;
}

.text {
	font-size: 0.9em;
	opacity: 0.8;
}

.name {
	overflow: hidden;
	font-size: 0.85em;
	font-weight: bold;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.button {
	flex-shrink: 0;
	margin-left: auto;
}

.input {
	display: none;
}
</style>
