<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader v-model:tab="tab" :actions="headerActions" :tabs="headerTabs" :swipable="true">
	<div class="_spacer" style="--MI_SPACER-w: 800px;">
		<div v-if="tab === 'all'">
			<MkStreamingNotificationsTimeline :class="$style.notifications" :excludeTypes="excludeTypes"/>
		</div>
		<div v-else-if="tab === 'mentions'">
			<MkNotesTimeline :paginator="mentionsPaginator"/>
		</div>
		<div v-else-if="tab === 'directNotes'">
			<MkNotesTimeline :paginator="directNotesPaginator"/>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, markRaw, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue';
import { notificationTypes } from 'misskey-js';
import type { PageHeaderItem } from '@/types/page-header.js';
import MkStreamingNotificationsTimeline from '@/components/MkStreamingNotificationsTimeline.vue';
import MkNotesTimeline from '@/components/MkNotesTimeline.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { Paginator } from '@/utility/paginator.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { updateCurrentAccount } from '@/accounts.js';
import { $i } from '@/i.js';

const tab = ref('all');

//#region 表示したら既読にする
// MISTEMS: 通知の画面を表示した時点で既読にし、バッジをサーバーの未読の状態にそろえる。
// バッジは readAllNotifications イベントで消える作りだが、ストリームが切れている間に既読にするとイベントが届かず、
// キャッシュ (KeepAlive) から戻ったときは取得そのものが行われないので、イベントに頼らない。
// バッジは 0 に決め打ちせず、既読にしたあとにサーバーから取り直した未読の値を使う (残っている未読があればその数を出す)
// 上流と同じく、既読にするのは「すべて」のタブを表示しているときだけにする (メンション・ダイレクトのタブでは既読にしない)
let active = false;
let syncing: Promise<void> | null = null;
let syncAgain = false;

function markAsReadOnShow() {
	if ($i == null || !active || tab.value !== 'all' || window.document.visibilityState !== 'visible') return;
	// 表示と再表示 (onMounted と onActivated) が続けて呼ばれても、問い合わせは同時に 1 本にする。
	// 問い合わせ中に呼ばれたときは捨てずに、終わったあとにもう一度実行する (その間に届いた通知も既読にするため)
	if (syncing != null) {
		syncAgain = true;
		return;
	}
	syncing = (async () => {
		try {
			// i/notifications の markAsRead は、既読にし終えてから応答する
			await misskeyApi('i/notifications', { limit: 1, markAsRead: true });
			const me = await misskeyApi('i');
			updateCurrentAccount({
				hasUnreadNotification: me.hasUnreadNotification,
				unreadNotificationsCount: me.unreadNotificationsCount,
			});
		} catch {
			// 失敗したときは、これまでどおりイベントで消えるのを待つ
		} finally {
			syncing = null;
			if (syncAgain) {
				syncAgain = false;
				markAsReadOnShow();
			}
		}
	})();
}

function onVisibilityChange() {
	// 通知の画面を開いたまま、ほかのアプリやタブから戻ってきたとき
	if (window.document.visibilityState === 'visible') markAsReadOnShow();
}

watch(tab, () => {
	markAsReadOnShow();
});

onMounted(() => {
	active = true;
	markAsReadOnShow();
	window.document.addEventListener('visibilitychange', onVisibilityChange);
});

onActivated(() => {
	active = true;
	markAsReadOnShow();
});

onDeactivated(() => {
	active = false;
});

onUnmounted(() => {
	active = false;
	window.document.removeEventListener('visibilitychange', onVisibilityChange);
});
//#endregion

const includeTypes = ref<string[] | null>(null);
const excludeTypes = computed(() => includeTypes.value ? notificationTypes.filter(t => !includeTypes.value!.includes(t)) : null);

const mentionsPaginator = markRaw(new Paginator('notes/mentions', {
	limit: 10,
}));

const directNotesPaginator = markRaw(new Paginator('notes/mentions', {
	limit: 10,
	params: {
		visibility: 'specified',
	},
}));

function setFilter(ev: PointerEvent) {
	const typeItems = notificationTypes.map(t => ({
		text: i18n.ts._notification._types[t],
		active: (includeTypes.value && includeTypes.value.includes(t)) ?? false,
		action: () => {
			includeTypes.value = [t];
		},
	}));
	const items = includeTypes.value != null ? [{
		icon: 'ti ti-x',
		text: i18n.ts.clear,
		action: () => {
			includeTypes.value = null;
		},
	}, { type: 'divider' as const }, ...typeItems] : typeItems;
	os.popupMenu(items, ev.currentTarget ?? ev.target);
}

const headerActions = computed<PageHeaderItem[]>(() => ([tab.value === 'all' ? {
	text: i18n.ts.filter,
	icon: 'ti ti-filter',
	highlighted: includeTypes.value != null,
	handler: setFilter,
} : undefined, tab.value === 'all' ? {
	text: i18n.ts.markAllAsRead,
	icon: 'ti ti-check',
	handler: () => {
		os.apiWithDialog('notifications/mark-all-as-read', {});
	},
} : undefined] as (PageHeaderItem | undefined)[]).filter(x => x !== undefined));

const headerTabs = computed(() => [{
	key: 'all',
	title: i18n.ts.all,
	icon: 'ti ti-point',
}, {
	key: 'mentions',
	title: i18n.ts.mentions,
	icon: 'ti ti-at',
}, {
	key: 'directNotes',
	title: i18n.ts.directNotes,
	icon: 'ti ti-mail',
}]);

definePage(() => ({
	title: i18n.ts.notifications,
	icon: 'ti ti-bell',
}));
</script>

<style module lang="scss">
.notifications {
	border-radius: var(--MI-radius);
	overflow: clip;
}
</style>
