<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<header :class="$style.root">
	<div v-if="mock" :class="$style.name">
		<MkUserName :user="note.user"/>
	</div>
	<MkA v-else v-user-preview="note.user.id" :class="$style.name" :to="userPage(note.user)">
		<MkUserName :user="note.user"/>
	</MkA>
	<div v-if="note.user.isBot" :class="$style.isBot">bot</div>
	<div :class="$style.username"><MkAcct :user="note.user"/></div>
	<div v-if="note.user.badgeRoles" :class="$style.badgeRoles">
		<img v-for="(role, i) in note.user.badgeRoles" :key="i" v-tooltip="role.name" :class="$style.badgeRole" :src="role.iconUrl!"/>
	</div>
	<div :class="$style.info">
		<div v-if="mock">
			<MkTime :time="note.createdAt" :mode="timeMode" colored/>
		</div>
		<!-- MkA も右クリックで自前のメニューを出すので、先 (capture) で受け取って MkA まで届かないようにする。
		     iOS ではリンクの長押しで contextmenu が出ないので、長押しを自前で判定して同じメニューを開く -->
		<span
			v-else
			:class="{ [$style.iosLongPress]: longPressEnabled }"
			@contextmenu.capture="showTimeMenu"
			@touchstart.passive="onTouchstart"
			@touchmove.passive="onTouchmove"
			@touchend="onTouchend"
			@touchcancel.passive="onTouchcancel"
		>
			<MkA :to="notePage(note)">
				<MkTime :time="note.createdAt" :mode="timeMode" colored/>
			</MkA>
		</span>
		<span v-if="note.visibility !== 'public'" style="margin-left: 0.5em;" :title="i18n.ts._visibility[note.visibility]">
			<i v-if="note.visibility === 'home'" class="ti ti-home"></i>
			<i v-else-if="note.visibility === 'followers'" class="ti ti-lock"></i>
			<i v-else-if="note.visibility === 'specified'" ref="specified" class="ti ti-mail"></i>
		</span>
		<span v-if="note.localOnly" style="margin-left: 0.5em;" :title="i18n.ts._visibility['disableFederation']"><i class="ti ti-rocket-off"></i></span>
		<span v-if="note.channel" style="margin-left: 0.5em;" :title="note.channel.name"><i class="ti ti-device-tv"></i></span>
	</div>
</header>
</template>

<script lang="ts" setup>
import { inject, computed, onUnmounted } from 'vue';
import * as Misskey from 'misskey-js';
import { i18n } from '@/i18n.js';
import { notePage } from '@@/js/note.js';
import { userPage } from '@@/js/user.js';
import { DI } from '@/di.js';
import * as os from '@/os.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { timemachineAvailable } from '@/utility/check-permissions.js';
import { formatTimestamp } from '@/utility/timemachine-format.js';
import { notificationNoteMenuKey } from '@/utility/get-notification-menu.js';
import { isIOS } from '@/utility/is-ios.js';
import { prefer } from '@/preferences.js';
import { useRouter } from '@/router.js';
import { url } from '@@/js/config.js';
import type { MenuItem } from '@/types/menu.js';

const props = withDefaults(defineProps<{
	note: Misskey.entities.Note;
	isRealtime?: boolean;
}>(), {
	isRealtime: false,
});

const router = useRouter();
const mock = inject(DI.mock, false);
const forceAbsoluteTime = inject<boolean>('forceAbsoluteTime', false);
// MISTEMS: 通知の一覧の中のノート (メンション・返信・引用) なら、時刻のメニューの末尾に通知の項目 (通知を消す) を足す
const notificationNoteMenu = inject(notificationNoteMenuKey, null);

// リアルタイムノートの場合は常に相対時刻を使用
const timeMode = computed(() => props.isRealtime ? 'relative' : (forceAbsoluteTime ? 'absolute' : 'relative'));

// 時刻のリンクのメニュー。MkA の共通メニュー (ウィンドウで開く・ページで表示など) に、タイムマシンへの移動を足したもの
function showTimeMenu(ev: PointerEvent) {
	const selection = window.getSelection();
	if (selection && selection.toString() !== '') return;
	// MkA まで伝えない。ブラウザのメニューを止める (preventDefault) のは、メニューを出すときに os.contextMenu が行う
	ev.stopPropagation();

	const path = notePage(props.note);
	const menuItems: MenuItem[] = [{
		type: 'label',
		text: path,
	}, {
		icon: 'ti ti-app-window',
		text: i18n.ts.openInWindow,
		action: () => {
			os.pageWindow(path);
		},
	}, {
		icon: 'ti ti-player-eject',
		text: i18n.ts.showInPage,
		action: () => {
			router.pushByPath(path, 'forcePage');
		},
	}, { type: 'divider' }, {
		icon: 'ti ti-external-link',
		text: i18n.ts.openInNewTab,
		action: () => {
			window.open(path, '_blank', 'noopener');
		},
	}, {
		icon: 'ti ti-link',
		text: i18n.ts.copyLink,
		action: () => {
			copyToClipboard(`${url}${path}`);
		},
	}];

	if (timemachineAvailable) {
		// ノートの作成時刻に1分加算してタイムマシンへのジャンプ時刻を生成
		const noteTimestamp = new Date(props.note.createdAt).getTime() + 60000;
		const timemachinePath = `/timemachine?goto=${formatTimestamp(noteTimestamp, 'goto')}`;
		menuItems.push({ type: 'divider' }, {
			type: 'parent',
			icon: 'ti ti-clock-bolt',
			text: i18n.ts.jumpToTimemachine,
			children: [{
				icon: 'ti ti-app-window',
				text: i18n.ts.openInWindow,
				action: () => {
					os.pageWindow(timemachinePath);
				},
			}, {
				icon: 'ti ti-player-eject',
				text: i18n.ts.showInPage,
				action: () => {
					router.pushByPath(timemachinePath, 'forcePage');
				},
			}],
		});
	}

	if (notificationNoteMenu != null && notificationNoteMenu.noteId === props.note.id) {
		const notificationItems = notificationNoteMenu.getItems();
		if (notificationItems.length > 0) menuItems.push({ type: 'divider' }, ...notificationItems);
	}

	os.contextMenu(menuItems, ev);
}

//#region iOS の長押し
// MISTEMS: iOS の WebKit はリンクを長押ししても contextmenu を出さず、OS のリンクのメニューを出す。
// 時刻は長押しを自前で判定して、右クリックと同じ時刻のメニューを開く (通知の一覧では、通知を消す項目もここから使う)。
// feat/hashtag-mute-menu の MkHashtag.vue と同じ作り。ブランチの依存をなくすため、共通化せずに書き写している
const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

// 右クリックで OS のメニューを出す設定 (contextMenu が app 以外) のときは、os.contextMenu がメニューを出さないので扱わない
const longPressEnabled = computed(() => isIOS() && prefer.r.contextMenu.value === 'app');

let longPressTimer: number | null = null;
let longPressed = false;
let startX = 0;
let startY = 0;
let releaseMouseTimer: number | null = null;
let blockingMousedown = false;

// iOS は長押しの途中 (指を離す前) に mousedown を送ってくる。
// メニューは外側の mousedown で閉じるので、長押しでメニューを開いてから指を離した少しあとまで、mousedown をメニューに届けない
const RELEASE_MOUSE_DELAY_MS = 400;

function blockMousedown(ev: MouseEvent) {
	ev.stopPropagation();
	ev.preventDefault();
}

function startBlockingMousedown() {
	if (releaseMouseTimer != null) {
		window.clearTimeout(releaseMouseTimer);
		releaseMouseTimer = null;
	}
	blockingMousedown = true;
	window.addEventListener('mousedown', blockMousedown, true);
}

function stopBlockingMousedown(delay = 0) {
	if (releaseMouseTimer != null) window.clearTimeout(releaseMouseTimer);
	releaseMouseTimer = window.setTimeout(() => {
		releaseMouseTimer = null;
		blockingMousedown = false;
		window.removeEventListener('mousedown', blockMousedown, true);
	}, delay);
}

function cancelLongPress() {
	if (longPressTimer != null) {
		window.clearTimeout(longPressTimer);
		longPressTimer = null;
	}
}

function onTouchstart(ev: TouchEvent) {
	cancelLongPress();
	// 2 本目の指では長押しを始めない (開いたメニューの後始末の状態も変えない)
	if (!longPressEnabled.value || ev.touches.length !== 1) return;
	longPressed = false;

	const target = ev.currentTarget;
	if (!(target instanceof HTMLElement)) return;
	startX = ev.touches[0].clientX;
	startY = ev.touches[0].clientY;

	longPressTimer = window.setTimeout(() => {
		longPressTimer = null;
		longPressed = true;
		startBlockingMousedown();
		// 時刻の contextmenu の処理 (showTimeMenu) に渡して、右クリックと同じメニューを開く
		target.dispatchEvent(new PointerEvent('contextmenu', {
			bubbles: true,
			cancelable: true,
			clientX: startX,
			clientY: startY,
		}));
	}, LONG_PRESS_MS);
}

function onTouchmove(ev: TouchEvent) {
	const touch = ev.touches[0];
	if (touch == null) return;
	if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > MOVE_TOLERANCE_PX) cancelLongPress();
}

function onTouchend(ev: TouchEvent) {
	cancelLongPress();
	if (longPressed) {
		// メニューを開いたあとに指を離したときの click (ノートのページへの移動) を止める
		ev.preventDefault();
		longPressed = false;
	}
	releaseMousedownWhenAllFingersUp(ev);
}

function onTouchcancel(ev: TouchEvent) {
	cancelLongPress();
	longPressed = false;
	releaseMousedownWhenAllFingersUp(ev);
}

function releaseMousedownWhenAllFingersUp(ev: TouchEvent) {
	if (blockingMousedown && ev.touches.length === 0) stopBlockingMousedown(RELEASE_MOUSE_DELAY_MS);
}

onUnmounted(() => {
	cancelLongPress();
	if (releaseMouseTimer != null) window.clearTimeout(releaseMouseTimer);
	blockingMousedown = false;
	window.removeEventListener('mousedown', blockMousedown, true);
});
//#endregion
</script>

<style lang="scss" module>
.root {
	display: flex;
	align-items: baseline;
	white-space: nowrap;
}

.name {
	flex-shrink: 1;
	display: block;
	margin: 0 .5em 0 0;
	padding: 0;
	overflow: hidden;
	font-size: 1em;
	font-weight: bold;
	text-decoration: none;
	text-overflow: ellipsis;

	&:hover {
		text-decoration: underline;
	}
}

.isBot {
	flex-shrink: 0;
	align-self: center;
	margin: 0 .5em 0 0;
	padding: 1px 6px;
	font-size: 80%;
	border: solid 0.5px var(--MI_THEME-divider);
	border-radius: 3px;
}

.username {
	flex-shrink: 9999999;
	margin: 0 .5em 0 0;
	overflow: hidden;
	text-overflow: ellipsis;
}

.iosLongPress {
	// OS のリンクのメニューと文字の選択を出さない
	-webkit-touch-callout: none;
	-webkit-user-select: none;
	user-select: none;
}

.info {
	flex-shrink: 0;
	margin-left: auto;
	font-size: 0.9em;
}

.badgeRoles {
	margin: 0 .5em 0 0;
}

.badgeRole {
	height: 1.3em;
	vertical-align: -20%;

	& + .badgeRole {
		margin-left: 0.2em;
	}
}
</style>
