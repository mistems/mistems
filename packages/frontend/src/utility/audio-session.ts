/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// iOS で、音を出して動画を再生したあとから、効果音がほかのアプリの音楽 (Spotify など) を止めるのを防ぐ。
// WebKit は、音を出す動画・音声が無いときは Web Audio をほかの音と混ぜる (ambient) が、
// 音を出して再生した <video>・<audio> が一度でもあると、止めたり閉じたりしても次の割り込み (電話など) まで
// 音の種類を「メディアの再生」のままにする。その状態で効果音を鳴らすと、ほかのアプリの音を止めてしまう。
// そこで Audio Session API (navigator.audioSession。WebKit は iOS 16.4 から) で音の種類を明示的に決める。
// - 音の出る動画・音声の再生中: 'auto' ('ambient' のままだと、消音スイッチで動画の音が消える)
// - それ以外: 'ambient'
// navigator.audioSession が無い環境では何もしない。

export type AudioSessionType = 'auto' | 'ambient';

type AudioSessionLike = { type: string };

type MediaLike = {
	tagName?: string;
	paused?: boolean;
	ended?: boolean;
	muted?: boolean;
	volume?: number;
	isConnected?: boolean;
};

const MEDIA_EVENTS = ['play', 'playing', 'pause', 'ended', 'emptied', 'volumechange'] as const;

/** その要素が今、音を出して再生しているか (消音・一時停止・終了・音量 0・ページから外れたものは除く) */
export function isAudibleMedia(el: MediaLike | null | undefined): boolean {
	if (el == null) return false;
	const tag = (el.tagName ?? '').toUpperCase();
	if (tag !== 'VIDEO' && tag !== 'AUDIO') return false;
	if (el.paused === true || el.ended === true || el.muted === true) return false;
	if (el.volume === 0) return false;
	return el.isConnected !== false;
}

/** ページの動画・音声から、音の種類を決める */
export function decideAudioSessionType(mediaElements: Iterable<MediaLike>): AudioSessionType {
	for (const el of mediaElements) {
		if (isAudibleMedia(el)) return 'auto';
	}
	return 'ambient';
}

function getAudioSession(nav: Navigator): AudioSessionLike | null {
	const session = (nav as Navigator & { audioSession?: AudioSessionLike }).audioSession;
	if (session == null || !('type' in session)) return null;
	return session;
}

function applyAudioSessionType(session: AudioSessionLike, type: AudioSessionType): void {
	try {
		if (session.type !== type) session.type = type;
	} catch {
		// 変えられなければそのままにする
	}
}

let watching = false;

/**
 * 動画・音声の再生と停止を聞き、音の種類を決め直す。
 * 再生中の要素がページから外れると (再生したままライトボックスを閉じたときなど)、pause が document まで届かないので、
 * 再生した要素そのものにも聞き手を付ける。
 */
function watchMediaElements(doc: Document, session: AudioSessionLike): void {
	if (watching) return;
	watching = true;

	const watched = new WeakSet<EventTarget>();
	const onMediaEvent = (ev: Event) => {
		const el = ev.target;
		if (el != null && isAudibleMedia(el as MediaLike) && !watched.has(el)) {
			watched.add(el);
			for (const type of MEDIA_EVENTS) el.addEventListener(type, onMediaEvent);
		}
		applyAudioSessionType(session, decideAudioSessionType(doc.querySelectorAll('video, audio')));
	};
	for (const type of MEDIA_EVENTS) doc.addEventListener(type, onMediaEvent, true);
}

/**
 * Web Audio で音を鳴らす直前に呼び、ページの動画・音声を数え直して音の種類を決める。
 * はじめて呼んだときに、動画・音声の再生と停止も聞き始める。
 */
export function updateAudioSessionType(nav: Navigator = window.navigator, doc: Document = window.document): void {
	const session = getAudioSession(nav);
	if (session == null) return;
	applyAudioSessionType(session, decideAudioSessionType(doc.querySelectorAll('video, audio')));
	watchMediaElements(doc, session);
}

/** テスト用: 聞き手を付けたかどうかの記録を戻す */
export function _resetAudioSessionWatcherForTest(): void {
	watching = false;
}
