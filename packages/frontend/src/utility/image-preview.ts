/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { defineAsyncComponent } from 'vue';
import * as Misskey from 'misskey-js';
import type { MenuItem } from '@/types/menu.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';

type PreviewImage = {
	url: string;
	name: string;
};

/** 「絵文字として確認」を開く。画像を渡さなければ、画像を選ぶところから始める */
export function openEmojiPreview(image?: PreviewImage) {
	const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkEmojiPreviewDialog.vue')), {
		url: image?.url,
		name: image?.name,
		user: $i,
	}, {
		closed: () => dispose(),
	});
}

/** 「アイコンデコレーションとして確認」を開く。画像を渡さなければ、画像を選ぶところから始める */
export function openAvatarDecorationPreview(image?: PreviewImage) {
	const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkAvatarDecorationPreviewDialog.vue')), {
		url: image?.url,
		name: image?.name,
	}, {
		closed: () => dispose(),
	});
}

/**
 * 「絵文字として確認」と「アイコンデコレーションとして確認」のメニューの項目。
 * file を渡すとその画像で開き、渡さなければ画像を選ぶところから始める。
 * 画像でないファイルには何も返さない。アイコンデコレーションは自分のアバターに付けて見せるので、ログインしているときだけ返す。
 */
export function getImagePreviewMenuItems(file?: Misskey.entities.DriveFile): MenuItem[] {
	if (file != null && !file.type.startsWith('image/')) return [];
	const image = file != null ? { url: file.url, name: file.name } : undefined;

	const items: MenuItem[] = [{
		text: i18n.ts._emojiPreview.title,
		icon: 'ti ti-mood-smile',
		action: () => openEmojiPreview(image),
	}];

	if ($i != null) {
		items.push({
			text: i18n.ts._avatarDecorationPreview.title,
			icon: 'ti ti-sparkles',
			action: () => openAvatarDecorationPreview(image),
		});
	}

	return items;
}
