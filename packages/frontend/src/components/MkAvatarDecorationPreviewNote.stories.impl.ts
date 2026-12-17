/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable import/no-default-export */
import type { StoryObj } from '@storybook/vue3';
import { file, userDetailed } from '../../.storybook/fakes.js';
import MkAvatarDecorationPreviewNote from './MkAvatarDecorationPreviewNote.vue';

export const Default = {
	render(args) {
		return {
			components: {
				MkAvatarDecorationPreviewNote,
			},
			setup() {
				return {
					args,
				};
			},
			template: '<MkAvatarDecorationPreviewNote v-bind="args" style="width: 600px;"/>',
		};
	},
	args: {
		user: userDetailed(),
		decorations: [{ url: file().url, angle: 0, flipH: false, offsetX: 0, offsetY: 0 }],
		lines: [90, 60],
	},
	parameters: {
		layout: 'centered',
	},
} satisfies StoryObj<typeof MkAvatarDecorationPreviewNote>;

export const WithoutDecoration = {
	...Default,
	args: {
		...Default.args,
		decorations: [],
	},
} satisfies StoryObj<typeof MkAvatarDecorationPreviewNote>;
