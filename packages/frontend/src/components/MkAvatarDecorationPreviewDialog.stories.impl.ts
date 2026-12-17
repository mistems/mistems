/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable import/no-default-export */
import type { StoryObj } from '@storybook/vue3';
import { file } from '../../.storybook/fakes.js';
import MkAvatarDecorationPreviewDialog from './MkAvatarDecorationPreviewDialog.vue';

export const Default = {
	render(args) {
		return {
			components: {
				MkAvatarDecorationPreviewDialog,
			},
			setup() {
				return {
					args,
				};
			},
			template: '<MkAvatarDecorationPreviewDialog v-bind="args"/>',
		};
	},
	args: {
		url: file().url,
		name: file().name,
	},
	parameters: {
		layout: 'centered',
	},
} satisfies StoryObj<typeof MkAvatarDecorationPreviewDialog>;

export const Empty = {
	...Default,
	args: {},
} satisfies StoryObj<typeof MkAvatarDecorationPreviewDialog>;
