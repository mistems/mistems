/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test } from 'vitest';
import {
	_resetAudioSessionWatcherForTest,
	decideAudioSessionType,
	isAudibleMedia,
	updateAudioSessionType,
} from '@/utility/audio-session.js';

type FakeMedia = {
	tagName: string;
	paused: boolean;
	ended: boolean;
	muted: boolean;
	volume: number;
	isConnected: boolean;
	listeners: Map<string, ((ev: Event) => void)[]>;
	addEventListener: (type: string, fn: (ev: Event) => void) => void;
	fire: (type: string) => void;
};

function media(tagName: string, init: Partial<Pick<FakeMedia, 'paused' | 'ended' | 'muted' | 'volume' | 'isConnected'>> = {}): FakeMedia {
	const el: FakeMedia = {
		tagName,
		paused: false,
		ended: false,
		muted: false,
		volume: 1,
		isConnected: true,
		...init,
		listeners: new Map(),
		addEventListener(type, fn) {
			el.listeners.set(type, [...(el.listeners.get(type) ?? []), fn]);
		},
		fire(type) {
			for (const fn of el.listeners.get(type) ?? []) fn({ target: el } as unknown as Event);
		},
	};
	return el;
}

function fakeDocument(elements: FakeMedia[]) {
	const listeners = new Map<string, ((ev: Event) => void)[]>();
	return {
		elements,
		querySelectorAll: () => elements.filter(el => el.isConnected),
		addEventListener(type: string, fn: (ev: Event) => void) {
			listeners.set(type, [...(listeners.get(type) ?? []), fn]);
		},
		// document まで届くイベント (ページにある要素のもの)
		dispatchFrom(el: FakeMedia, type: string) {
			if (!el.isConnected) return;
			for (const fn of listeners.get(type) ?? []) fn({ target: el } as unknown as Event);
		},
	};
}

describe('isAudibleMedia', () => {
	test('音を出して再生中の動画・音声だけを数える', () => {
		expect(isAudibleMedia(media('VIDEO'))).toBe(true);
		expect(isAudibleMedia(media('audio'))).toBe(true);
		expect(isAudibleMedia(media('VIDEO', { paused: true }))).toBe(false);
		expect(isAudibleMedia(media('VIDEO', { ended: true }))).toBe(false);
		expect(isAudibleMedia(media('VIDEO', { muted: true }))).toBe(false);
		expect(isAudibleMedia(media('VIDEO', { volume: 0 }))).toBe(false);
		expect(isAudibleMedia(media('VIDEO', { isConnected: false }))).toBe(false);
		expect(isAudibleMedia(media('IMG'))).toBe(false);
		expect(isAudibleMedia(null)).toBe(false);
	});
});

describe('decideAudioSessionType', () => {
	test('音の出る動画・音声があれば auto、なければ ambient', () => {
		expect(decideAudioSessionType([])).toBe('ambient');
		expect(decideAudioSessionType([media('VIDEO', { paused: true })])).toBe('ambient');
		expect(decideAudioSessionType([media('VIDEO', { paused: true }), media('AUDIO')])).toBe('auto');
	});
});

describe('updateAudioSessionType', () => {
	beforeEach(() => {
		_resetAudioSessionWatcherForTest();
	});

	test('audioSession がない環境では何もしない', () => {
		const doc = fakeDocument([media('VIDEO')]);
		expect(() => updateAudioSessionType({} as Navigator, doc as unknown as Document)).not.toThrow();
	});

	test('動画を再生したあとでも、止めてあれば効果音の前に ambient に戻す', () => {
		const session = { type: 'auto' };
		const video = media('VIDEO', { paused: true });
		const doc = fakeDocument([video]);
		updateAudioSessionType({ audioSession: session } as unknown as Navigator, doc as unknown as Document);
		expect(session.type).toBe('ambient');
	});

	test('音の出る動画の再生中は auto にする', () => {
		const session = { type: 'ambient' };
		const doc = fakeDocument([media('VIDEO')]);
		updateAudioSessionType({ audioSession: session } as unknown as Navigator, doc as unknown as Document);
		expect(session.type).toBe('auto');
	});

	test('効果音のあとに動画を再生・停止すると、イベントで決め直す', () => {
		const session = { type: 'auto' };
		const video = media('VIDEO', { paused: true });
		const doc = fakeDocument([video]);
		updateAudioSessionType({ audioSession: session } as unknown as Navigator, doc as unknown as Document);
		expect(session.type).toBe('ambient');

		video.paused = false;
		doc.dispatchFrom(video, 'play');
		expect(session.type).toBe('auto');

		video.paused = true;
		doc.dispatchFrom(video, 'pause');
		expect(session.type).toBe('ambient');
	});

	test('再生したまま要素がページから外れても、要素の pause で ambient に戻す', () => {
		const session = { type: 'ambient' };
		const video = media('VIDEO', { paused: true });
		const doc = fakeDocument([video]);
		updateAudioSessionType({ audioSession: session } as unknown as Navigator, doc as unknown as Document);

		video.paused = false;
		doc.dispatchFrom(video, 'play');
		expect(session.type).toBe('auto');

		// ライトボックスを閉じると、要素が外れてから pause が出る。document までは届かない
		video.isConnected = false;
		video.paused = true;
		doc.dispatchFrom(video, 'pause');
		video.fire('pause');
		expect(session.type).toBe('ambient');
	});
});
