<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!--
	画像をアイコンデコレーションとして付けたときの見え方を、自分のアバターで確かめるダイアログ。
	回転・位置・反転の範囲と刻みは、プロフィールの設定 (pages/settings/avatar-decoration.dialog.vue) と同じにする。
	デコレーションは管理者が登録したものしか付けられないので、ここでは見るだけで、付けるボタンは置かない。
-->

<template>
<MkModalWindow
	ref="dialog"
	:width="640"
	:height="image ? 580 : 400"
	@close="dialog?.close()"
	@closed="emit('closed')"
>
	<template #header><i class="ti ti-sparkles"></i> {{ i18n.ts._avatarDecorationPreview.title }}</template>

	<div class="_spacer _gaps" style="--MI_SPACER-min: 16px; --MI_SPACER-max: 20px;">
		<MkLocalImagePicker v-model="image" :large="image == null"/>

		<template v-if="image">
			<div :class="$style.editor">
				<div :class="$style.main">
					<MkAvatar :class="$style.mainAvatar" :user="$i" :decorations="decorations" forceShowDecoration/>
				</div>

				<div class="_gaps_s">
					<MkRange v-model="angle" continuousUpdate :min="-0.5" :max="0.5" :step="0.025" :textConverter="(v) => `${Math.floor(v * 360)}°`">
						<template #label>{{ i18n.ts.angle }}</template>
					</MkRange>
					<MkRange v-model="offsetX" continuousUpdate :min="-0.25" :max="0.25" :step="0.025" :textConverter="(v) => `${Math.floor(v * 100)}%`">
						<template #label>X {{ i18n.ts.position }}</template>
					</MkRange>
					<MkRange v-model="offsetY" continuousUpdate :min="-0.25" :max="0.25" :step="0.025" :textConverter="(v) => `${Math.floor(v * 100)}%`">
						<template #label>Y {{ i18n.ts.position }}</template>
					</MkRange>
					<div :class="$style.switchRow">
						<MkSwitch v-model="flipH">
							<template #label>{{ i18n.ts.flip }}</template>
						</MkSwitch>
						<MkButton small rounded :disabled="isInitial" @click="reset"><i class="ti ti-restore"></i> {{ i18n.ts.reset }}</MkButton>
					</div>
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
		</template>
	</div>
</MkModalWindow>
</template>

<script lang="ts" setup>
import { computed, ref, useTemplateRef } from 'vue';
import defaultLightTheme from '@@/themes/l-light.json5';
import defaultDarkTheme from '@@/themes/d-green-lime.json5';
import type { Theme } from '@@/js/theme.js';
import MkModalWindow from '@/components/MkModalWindow.vue';
import MkButton from '@/components/MkButton.vue';
import MkRange from '@/components/MkRange.vue';
import MkSwitch from '@/components/MkSwitch.vue';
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

.mainAvatar {
	width: 120px;
	height: 120px;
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
