<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!--
	画像をアバターデコレーションとして付けたときの見え方を、自分のアバターで確かめるダイアログ。
	回転・位置・反転の範囲と刻みは、プロフィールの設定 (pages/settings/avatar-decoration.dialog.vue) と同じにする。
	デコレーションは管理者が登録したものしか付けられないので、ここでは見るだけで、付けるボタンは置かない。
-->

<template>
<MkModalWindow
	ref="dialog"
	:width="640"
	:height="760"
	@close="dialog?.close()"
	@closed="emit('closed')"
>
	<template #header><i class="ti ti-sparkles"></i> {{ i18n.ts._avatarDecorationPreview.title }}</template>

	<!-- 何を確かめる画面か分かるよう、画像を選ぶ前からアバターとノートを出しておく -->
	<div class="_spacer _gaps" style="--MI_SPACER-min: 16px; --MI_SPACER-max: 20px;">
		<MkLocalImagePicker v-model="image"/>

		<div :class="$style.editor">
			<div :class="$style.main">
				<div :class="$style.mainFrame">
					<div v-if="showGuide" :class="[$style.guideFrame, $style.guideOverlay]" aria-hidden="true">
						<div :class="$style.guideSafe"><div :class="$style.guideCircle"></div></div>
					</div>
					<MkAvatar :class="$style.mainAvatar" :user="$i" :decorations="decorations" forceShowDecoration/>
				</div>
			</div>

			<div class="_gaps_s">
				<MkRange v-model="angle" continuousUpdate :disabled="image == null" :min="-0.5" :max="0.5" :step="0.025" :textConverter="(v) => `${Math.floor(v * 360)}°`">
					<template #label>{{ i18n.ts.angle }}</template>
				</MkRange>
				<MkRange v-model="offsetX" continuousUpdate :disabled="image == null" :min="-0.25" :max="0.25" :step="0.025" :textConverter="(v) => `${Math.floor(v * 100)}%`">
					<template #label>X {{ i18n.ts.position }}</template>
				</MkRange>
				<MkRange v-model="offsetY" continuousUpdate :disabled="image == null" :min="-0.25" :max="0.25" :step="0.025" :textConverter="(v) => `${Math.floor(v * 100)}%`">
					<template #label>Y {{ i18n.ts.position }}</template>
				</MkRange>
				<div :class="$style.switchRow">
					<MkSwitch v-model="flipH" :disabled="image == null">
						<template #label>{{ i18n.ts.flip }}</template>
					</MkSwitch>
					<MkButton small rounded :disabled="isInitial" @click="reset"><i class="ti ti-restore"></i> {{ i18n.ts.reset }}</MkButton>
				</div>
			</div>
		</div>

		<!-- 推奨の大きさの案内。図は、アバターデコレーションのテンプレートと同じ割合で描く -->
		<div :class="$style.guide">
			<div :class="[$style.guideFrame, $style.guideFigure]" aria-hidden="true">
				<div :class="$style.guideSafe"><div :class="$style.guideCircle"></div></div>
			</div>
			<div class="_gaps_s" :class="$style.guideBody">
				<div>{{ i18n.ts._avatarDecorationPreview.guide }}</div>
				<div v-if="imageSize" :class="$style.imageSize">
					{{ i18n.tsx._avatarDecorationPreview.imageSize({ width: imageSize.width, height: imageSize.height }) }}
					<span v-if="imageSize.width !== imageSize.height" :class="$style.warn"><i class="ti ti-alert-triangle"></i> {{ i18n.ts._avatarDecorationPreview.notSquare }}</span>
				</div>
				<MkSwitch v-model="showGuide">
					<template #label>{{ i18n.ts._avatarDecorationPreview.showGuide }}</template>
				</MkSwitch>
			</div>
		</div>

		<div :class="$style.samples">
			<div
				v-for="sample in samples"
				:key="sample.key"
				:class="$style.sample"
				:style="sample.themeVars"
			>
				<MkAvatar :style="{ width: `${sample.size}px`, height: `${sample.size}px`, margin: `${sample.size / 2}px 0` }" :user="$i" :decorations="decorations" forceShowDecoration/>
				<div :class="$style.sampleLabel">{{ sample.label }}</div>
			</div>
		</div>

		<!-- 単体では見栄えがよくても、続けて並ぶとくどくないかを確かめるため、同じ人のノートを続けて並べる -->
		<div class="_gaps_s">
			<div :class="$style.sectionLabel">{{ i18n.ts._avatarDecorationPreview.timeline }}</div>
			<div :class="$style.timeline">
				<MkAvatarDecorationPreviewNote
					v-for="(lines, i) in noteLines"
					:key="i"
					:class="$style.timelineNote"
					:user="$i"
					:decorations="decorations"
					:lines="lines"
				/>
			</div>
		</div>
	</div>
</MkModalWindow>
</template>

<script lang="ts" setup>
import { computed, ref, useTemplateRef, watch } from 'vue';
import defaultLightTheme from '@@/themes/l-light.json5';
import defaultDarkTheme from '@@/themes/d-green-lime.json5';
import type { Theme } from '@@/js/theme.js';
import MkModalWindow from '@/components/MkModalWindow.vue';
import MkButton from '@/components/MkButton.vue';
import MkRange from '@/components/MkRange.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkAvatarDecorationPreviewNote from '@/components/MkAvatarDecorationPreviewNote.vue';
import MkLocalImagePicker from '@/components/MkLocalImagePicker.vue';
import type { LocalImage } from '@/components/MkLocalImagePicker.vue';
import { i18n } from '@/i18n.js';
import { ensureSignin } from '@/i.js';
import { prefer } from '@/preferences.js';
import { compileTheme, compiledThemeToCssVars } from '@/theme.js';

const props = defineProps<{
	/** デコレーションとして表示する画像の URL。省略すると、画像を選ぶところから始める */
	url?: string;
	/** 画像のファイル名 */
	name?: string;
}>();

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();

const $i = ensureSignin();

const dialog = useTemplateRef('dialog');

const image = ref<LocalImage | null>(props.url != null ? { url: props.url, name: props.name ?? '' } : null);

const angle = ref(0);
const offsetX = ref(0);
const offsetY = ref(0);
const flipH = ref(false);

const showGuide = ref(false);

/** 選んだ画像の大きさ。読み込めるまでと、大きさを持たない画像 (一部の SVG) では null */
const imageSize = ref<{ width: number; height: number } | null>(null);

watch(() => image.value?.url, (url) => {
	imageSize.value = null;
	if (url == null) return;
	const img = new Image();
	img.onload = () => {
		// 読み込んでいる間に別の画像に替わっていたら、古い結果は使わない
		if (image.value?.url !== url || img.naturalWidth === 0) return;
		imageSize.value = { width: img.naturalWidth, height: img.naturalHeight };
	};
	img.src = url;
}, { immediate: true });

/** タイムラインに並べるダミーのノートの、本文の行の長さ (%) */
const noteLines = [[92, 58], [74], [96, 88, 40], [63]];

const isInitial = computed(() => angle.value === 0 && offsetX.value === 0 && offsetY.value === 0 && !flipH.value);

/** 確認しているデコレーションだけを付ける (今付けているデコレーションは重ねない) */
const decorations = computed(() => image.value == null ? [] : [{
	url: image.value.url,
	angle: angle.value,
	flipH: flipH.value,
	offsetX: offsetX.value,
	offsetY: offsetY.value,
}]);

function themeToVars(theme: Theme) {
	return {
		...compiledThemeToCssVars(compileTheme(theme)),
		colorScheme: theme.base === 'dark' ? 'dark' : 'light',
	};
}

/** ノートの中のアバターの大きさ (MkNote.vue の既定とスマホの幅) × 今のライト・ダークのテーマ */
const samples = computed(() => {
	const themes = [
		{ key: 'light', label: i18n.ts.light, vars: themeToVars(prefer.s.lightTheme ?? defaultLightTheme) },
		{ key: 'dark', label: i18n.ts.dark, vars: themeToVars(prefer.s.darkTheme ?? defaultDarkTheme) },
	];
	return themes.flatMap(theme => [58, 46].map(size => ({
		key: `${theme.key}-${size}`,
		size,
		label: `${theme.label} / ${size}px`,
		themeVars: theme.vars,
	})));
});

function reset() {
	angle.value = 0;
	offsetX.value = 0;
	offsetY.value = 0;
	flipH.value = false;
}
</script>

<style lang="scss" module>
.editor {
	display: grid;
	grid-template-columns: 240px 1fr;
	align-items: center;
	gap: 16px;
}

/* デコレーションはアバターの上下左右に大きさの半分ずつはみ出すので、その分の余白をとる */
.main {
	display: flex;
	justify-content: center;
	padding: 60px 0;
}

.mainFrame {
	position: relative;
	width: 120px;
	height: 120px;
}

.mainAvatar {
	width: 120px;
	height: 120px;
}

/*
 * 推奨の大きさの図。デコレーションの画像はアバターの 2 倍の大きさで中央に重なる (MkAvatar.vue の .decoration)。
 * テンプレートと同じく、画像の中央の半分の円がアバター、中央の 3/4 が収めるとよい範囲 (緑)、その外が描ける範囲 (赤) になる
 */
.guideFrame {
	display: flex;
	align-items: center;
	justify-content: center;
	background: var(--MI_THEME-error);
}

.guideSafe {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 75%;
	height: 75%;
	background: var(--MI_THEME-success);
}

.guideCircle {
	width: calc(100% * 2 / 3);
	height: calc(100% * 2 / 3);
	border-radius: 100%;
	background: var(--MI_THEME-panel);
}

/* デコレーションの画像と同じ場所 (アバターの 2 倍の大きさで中央) に、アバターの後ろへ重ねる */
.guideOverlay {
	position: absolute;
	top: -50%;
	left: -50%;
	width: 200%;
	height: 200%;
	opacity: 0.4;
	pointer-events: none;
}

.guide {
	display: flex;
	align-items: flex-start;
	gap: 14px;
	padding: 12px 14px;
	font-size: 0.9em;
	background: var(--MI_THEME-panel);
	border-radius: var(--MI-radius);
}

.guideFigure {
	flex-shrink: 0;
	width: 64px;
	height: 64px;
}

.guideBody {
	flex: 1;
	min-width: 0;
}

.imageSize {
	opacity: 0.8;
}

.warn {
	margin-left: 0.5em;
	color: var(--MI_THEME-warn);
}

.sectionLabel {
	font-size: 0.85em;
	opacity: 0.7;
}

/* タイムラインと同じく、1 枚のパネルの中にノートを区切り線で並べる */
.timeline {
	container-type: inline-size;
	overflow: clip;
	background: var(--MI_THEME-panel);
	border-radius: var(--MI-radius);
}

.timelineNote + .timelineNote {
	border-top: solid 0.5px var(--MI_THEME-divider);
}

.samples {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: 8px;
}

.sample {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 6px 4px 8px;
	background: var(--MI_THEME-panel);
	color: var(--MI_THEME-fg);
	border-radius: var(--MI-radius);
}

.sampleLabel {
	font-size: 0.75em;
	opacity: 0.7;
	white-space: nowrap;
}

.switchRow {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

@container (max-width: 500px) {
	.editor {
		grid-template-columns: 1fr;
	}

	.samples {
		grid-template-columns: repeat(2, 1fr);
	}
}
</style>
