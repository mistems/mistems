/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable import/no-default-export */
import { ref } from 'vue';
import type { StoryObj } from '@storybook/vue3';
import { file } from '../../.storybook/fakes.js';
import MkLocalImagePicker from './MkLocalImagePicker.vue';
import type { LocalImage } from './MkLocalImagePicker.vue';

export const Default = {
	render(args) {
		return {
			components: {
				MkLocalImagePicker,
			},
			setup() {
				const image = ref<LocalImage | null>(args.modelValue ?? null);
				return {
					args,
					image,
				};
			},
			template: '<MkLocalImagePicker v-model="image" :large="args.large" style="width: 500px;"/>',
		};
	},
	args: {
		modelValue: { url: file().url, name: file().name },
		large: false,
	},
	parameters: {
		layout: 'centered',
	},
} satisfies StoryObj<typeof MkLocalImagePicker>;

export const Empty = {
	...Default,
	args: {
		modelValue: null,
		large: true,
	},
} satisfies StoryObj<typeof MkLocalImagePicker>;
