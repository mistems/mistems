/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, assert, beforeEach, describe, test, vi } from 'vitest';
import { ref } from 'vue';
import { cleanup, createEvent, fireEvent, render } from '@testing-library/vue';
import * as Misskey from 'misskey-js';
import { directives } from '@/directives/index.js';
import { components } from '@/components/index.js';
import MkNoteHeader from '@/components/MkNoteHeader.vue';
import * as os from '@/os.js';
import type { MenuItem } from '@/types/menu.js';
import { prefer } from '@/preferences.js';
import { notificationNoteMenuKey } from '@/utility/get-notification-menu.js';

const mocks = vi.hoisted(() => ({
	ios: true,
}));

vi.mock('@/utility/is-ios.js', () => ({
	isIOS: () => mocks.ios,
}));

vi.mock('@/os.js', () => ({
	contextMenu: vi.fn(),
	pageWindow: vi.fn(),
	popup: vi.fn(),
}));

type ButtonItem = { text?: string; type?: string };

const note = {
	id: 'note1',
	createdAt: new Date().toISOString(),
	text: 'hello',
	visibility: 'public',
	localOnly: false,
	channel: null,
	user: {
		id: 'user1',
		username: 'alice',
		host: null,
		name: 'Alice',
		isBot: false,
		emojis: {},
		badgeRoles: [],
		avatarUrl: null,
		avatarBlurhash: null,
		avatarDecorations: [],
		onlineStatus: 'unknown',
	},
} as unknown as Misskey.entities.Note;

describe('iOS でノートの時刻を長押しすると、右クリックと同じ時刻のメニューを開く', () => {
	const contextMenu = vi.mocked(os.contextMenu);
	const contextMenuSetting = ref('app');

	beforeEach(() => {
		vi.useFakeTimers();
		contextMenu.mockClear();
		mocks.ios = true;
		contextMenuSetting.value = 'app';
		(prefer.r as Record<string, unknown>).contextMenu = contextMenuSetting;
	});

	afterEach(() => {
		cleanup();
		vi.useRealTimers();
		delete (prefer.r as Record<string, unknown>).contextMenu;
	});

	const renderTime = (provide: Record<symbol, unknown> = {}) => {
		const result = render(MkNoteHeader, { props: { note }, global: { directives, components, provide } });
		const anchor = result.container.querySelector('a[href="/notes/note1"]');
		assert.exists(anchor);
		return anchor!;
	};

	const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });

	/** 指を離して、そのあとの click (ページの移動) を止めたかを返す */
	const touchEndPrevented = async (el: Element): Promise<boolean> => {
		const ev = createEvent.touchEnd(el, { touches: [] });
		await fireEvent(el, ev);
		return ev.defaultPrevented;
	};

	test('長押しで時刻のメニューが開き、指を離したときのページの移動を止める', async () => {
		const anchor = renderTime();
		await fireEvent.touchStart(anchor, touch(10, 10));
		vi.advanceTimersByTime(499);
		assert.strictEqual(contextMenu.mock.calls.length, 0);
		vi.advanceTimersByTime(1);
		assert.strictEqual(contextMenu.mock.calls.length, 1);

		assert.isTrue(await touchEndPrevented(anchor));
	});

	test('通知の一覧の中のノートなら、長押しのメニューにも通知の項目が入る', async () => {
		const anchor = renderTime({
			[notificationNoteMenuKey as symbol]: { noteId: 'note1', getItems: () => [{ text: 'この通知を削除' }] },
		});
		await fireEvent.touchStart(anchor, touch(10, 10));
		vi.advanceTimersByTime(500);
		assert.strictEqual(contextMenu.mock.calls.length, 1);
		const items = contextMenu.mock.calls[0][0] as MenuItem[] as ButtonItem[];
		assert.exists(items.find(i => i.text === 'この通知を削除'));
	});

	test('メニューを開いてから指を離した少しあとまで、iOS が送る mousedown でメニューを閉じさせない', async () => {
		const anchor = renderTime();
		const onBodyMousedown = vi.fn();
		document.body.addEventListener('mousedown', onBodyMousedown);
		try {
			await fireEvent.touchStart(anchor, touch(10, 10));
			vi.advanceTimersByTime(500);
			assert.strictEqual(contextMenu.mock.calls.length, 1);

			// 指を離す前に iOS が送る mousedown
			await fireEvent.mouseDown(anchor);
			assert.strictEqual(onBodyMousedown.mock.calls.length, 0);

			await touchEndPrevented(anchor);
			await fireEvent.mouseDown(anchor);
			assert.strictEqual(onBodyMousedown.mock.calls.length, 0);

			// 少し待てば、ふつうに届く (メニューの外を押せば閉じる)
			vi.advanceTimersByTime(400);
			await fireEvent.mouseDown(document.body);
			assert.strictEqual(onBodyMousedown.mock.calls.length, 1);
		} finally {
			document.body.removeEventListener('mousedown', onBodyMousedown);
		}
	});

	test('すぐに離したら (タップ) メニューは開かず、ページの移動も止めない', async () => {
		const anchor = renderTime();
		await fireEvent.touchStart(anchor, touch(10, 10));
		vi.advanceTimersByTime(200);
		assert.isFalse(await touchEndPrevented(anchor));
		vi.advanceTimersByTime(1000);
		assert.strictEqual(contextMenu.mock.calls.length, 0);
	});

	test('指が動いたら (スクロール) メニューは開かない', async () => {
		const anchor = renderTime();
		await fireEvent.touchStart(anchor, touch(10, 10));
		await fireEvent.touchMove(anchor, touch(10, 40));
		vi.advanceTimersByTime(1000);
		assert.strictEqual(contextMenu.mock.calls.length, 0);
	});

	test('右クリックで OS のメニューを出す設定なら、長押しを扱わない', async () => {
		contextMenuSetting.value = 'native';
		const anchor = renderTime();
		await fireEvent.touchStart(anchor, touch(10, 10));
		vi.advanceTimersByTime(1000);
		assert.strictEqual(contextMenu.mock.calls.length, 0);
		assert.isFalse(await touchEndPrevented(anchor));
	});

	test('メニューを開いたまま 2 本目の指が触れても、指をすべて離せば mousedown を止めるのをやめる', async () => {
		const anchor = renderTime();
		const onBodyMousedown = vi.fn();
		document.body.addEventListener('mousedown', onBodyMousedown);
		try {
			await fireEvent.touchStart(anchor, touch(10, 10));
			vi.advanceTimersByTime(500);
			assert.strictEqual(contextMenu.mock.calls.length, 1);

			await fireEvent.touchStart(anchor, { touches: [{ clientX: 10, clientY: 10 }, { clientX: 50, clientY: 50 }] });
			await fireEvent.touchEnd(anchor, { touches: [{ clientX: 10, clientY: 10 }] });
			await fireEvent.touchEnd(anchor, { touches: [] });
			vi.advanceTimersByTime(400);
			await fireEvent.mouseDown(document.body);
			assert.strictEqual(onBodyMousedown.mock.calls.length, 1);
		} finally {
			document.body.removeEventListener('mousedown', onBodyMousedown);
		}
	});

	test('iOS 以外では長押しを扱わない', async () => {
		mocks.ios = false;
		const anchor = renderTime();
		await fireEvent.touchStart(anchor, touch(10, 10));
		vi.advanceTimersByTime(1000);
		assert.strictEqual(contextMenu.mock.calls.length, 0);
	});
});
