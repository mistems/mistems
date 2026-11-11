/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { nextTick, ref, defineAsyncComponent } from 'vue';
import getCaretCoordinates from 'textarea-caret';
import { toASCII } from 'punycode.js';
import type { Ref } from 'vue';
import type { CompleteInfo } from '@/components/MkAutocomplete.vue';
import { popup } from '@/os.js';
import { prefer } from '@/preferences.js';
import { EMOJI_QUERY_SEPARATOR, shouldOpenEmojiSuggestion } from '@/utility/kana-to-hira.js';

/** 末尾が `$[タグ名.引数` の形になっているかを判定する。1: タグ名, 2: 引数部分 */
const MFM_PARAM_QUERY_REGEX = /\$\[([a-zA-Z0-9]+)\.([^\s\]]*)$/;

export type SuggestionType = 'user' | 'hashtag' | 'emoji' | 'mfmTag' | 'mfmParam';

type CompleteProps<T extends keyof CompleteInfo> = {
	type: T;
	value: CompleteInfo[T]['payload'];
};

function isCompleteType<T extends keyof CompleteInfo>(expectedType: T, props: CompleteProps<keyof CompleteInfo>): props is CompleteProps<T> {
	return props.type === expectedType;
}

export class Autocomplete {
	private suggestion: {
		x: Ref<number>;
		y: Ref<number>;
		q: Ref<any>;
		close: () => void;
	} | null;
	private textarea: HTMLInputElement | HTMLTextAreaElement;
	private currentType: keyof CompleteInfo | undefined;
	private textRef: Ref<string | number | null>;
	private opening: boolean;
	private onlyType: SuggestionType[];
	// MISTEMS: IME で変換中か。変換中は、候補が 0 件の語のあとのスペースで閉じる判定をしない
	private composing = false;
	// MISTEMS: 開いている絵文字の候補で最後に検索した検索語と、その候補の件数 (MkAutocomplete から受け取る)
	private lastEmojiSearch: { query: string; count: number } | null = null;

	private get text(): string {
		// Use raw .value to get the latest value
		// (Because v-model does not update while composition)
		return this.textarea.value;
	}

	private set text(text: string) {
		// MISTEMS: IME で変換中は v-model が textarea に値を書き戻さない (Vue の vModelText は el.composing の間は更新を捨てる) ので、textarea にも直接書く
		this.textarea.value = text;
		// Use ref value to notify other watchers
		// (Because .value setter never fires input/change events)
		this.textRef.value = text;
	}

	/**
	 * 対象のテキストエリアを与えてインスタンスを初期化します。
	 */
	constructor(textarea: HTMLInputElement | HTMLTextAreaElement, textRef: Ref<string | number | null>, onlyType?: SuggestionType[]) {
		//#region BIND
		this.onInput = this.onInput.bind(this);
		this.onCompositionStart = this.onCompositionStart.bind(this);
		this.onCompositionEnd = this.onCompositionEnd.bind(this);
		this.onKeyup = this.onKeyup.bind(this);
		this.commitComposition = this.commitComposition.bind(this);
		this.complete = this.complete.bind(this);
		this.close = this.close.bind(this);
		//#endregion

		this.suggestion = null;
		this.textarea = textarea;
		this.textRef = textRef;
		this.opening = false;
		this.onlyType = onlyType ?? ['user', 'hashtag', 'emoji', 'mfmTag', 'mfmParam'];

		this.attach();
	}

	/**
	 * このインスタンスにあるテキストエリアの入力のキャプチャを開始します。
	 */
	public attach() {
		this.textarea.addEventListener('input', this.onInput);
		this.textarea.addEventListener('compositionstart', this.onCompositionStart);
		this.textarea.addEventListener('compositionend', this.onCompositionEnd);
		this.textarea.addEventListener('keyup', this.onKeyup);
	}

	/**
	 * このインスタンスにあるテキストエリアの入力のキャプチャを解除します。
	 */
	public detach() {
		this.textarea.removeEventListener('input', this.onInput);
		this.textarea.removeEventListener('compositionstart', this.onCompositionStart);
		this.textarea.removeEventListener('compositionend', this.onCompositionEnd);
		this.textarea.removeEventListener('keyup', this.onKeyup);
		this.close();
	}

	private onCompositionStart() {
		this.composing = true;
	}

	/**
	 * MISTEMS: 変換を確定したら、確定した文字列で判定し直す
	 */
	private onCompositionEnd() {
		this.composing = false;
		this.onInput(undefined, true);
	}

	/**
	 * MISTEMS: 候補を開いている間に ← → などでキャレットを動かしたら、キャレットの位置で判定し直す (検索語の外に出たら閉じる)
	 */
	private onKeyup(event: Event) {
		if (this.suggestion == null || !(event instanceof KeyboardEvent) || event.isComposing) return;
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
		this.onInput();
	}

	/**
	 * テキスト入力時
	 */
	private onInput(event?: Event, committed = false) {
		const composing = this.composing || (event instanceof InputEvent && event.isComposing);
		const caretPos = Number(this.textarea.selectionStart);
		const text = this.text.substring(0, caretPos).split('\n').pop()!;

		// メンションに含められる文字のみで構成された、最も末尾にある文字列を抽出
		const mentionCandidate = text.split(/[^a-zA-Z0-9_@.\-]+/).pop()!;

		const mentionIndex = mentionCandidate.lastIndexOf('@');
		const hashtagIndex = text.lastIndexOf('#');
		const emojiIndex = text.lastIndexOf(':');
		const mfmTagIndex = text.lastIndexOf('$');

		const max = Math.max(
			mentionIndex,
			hashtagIndex,
			emojiIndex,
			mfmTagIndex);

		if (max === -1) {
			this.close();
			return;
		}

		// キャレットが `$[タグ名.引数` の引数部分にある場合のみ引数補完の対象とする
		const mfmParamMatch = MFM_PARAM_QUERY_REGEX.exec(text);

		const maybeMention = mentionIndex !== -1;
		const isHashtag = hashtagIndex !== -1;
		const isMfmParam = mfmParamMatch != null;
		const isMfmTag = mfmTagIndex !== -1 && !isMfmParam;
		const isEmoji = emojiIndex !== -1 && text.split(/:[a-z0-9_+\-]+:/).pop()!.includes(':');
		// :ok:などを🆗にするたいおぷ
		const isEmojiCompleteToUnicode = !isEmoji && emojiIndex === text.length - 1;

		let opened = false;

		if (maybeMention && this.onlyType.includes('user')) {
			// ユーザのサジェスト中に@を入力すると、その位置から新たにユーザ名を取りなおそうとしてしまう
			// この動きはリモートユーザのサジェストを阻害するので、@を検知したらその位置よりも前の@を探し、
			// ホスト名を含むリモートのユーザ名を全て拾えるようにする
			const mentionIndexAlt = mentionCandidate.lastIndexOf('@', mentionIndex - 1);

			// @が連続している場合、1つ目を無視する
			const mentionIndexLeft = (mentionIndexAlt !== -1 && mentionIndexAlt !== mentionIndex - 1) ? mentionIndexAlt : mentionIndex;

			// メンションを構成する条件を満たしているか確認する
			const isMention = mentionIndexLeft === 0 || '_@.-'.includes(mentionCandidate[mentionIndexLeft - 1]);

			if (isMention) {
				const username = mentionCandidate.substring(mentionIndexLeft + 1);
				if (username !== '' && username.match(/^[a-zA-Z0-9_@.\-]+$/)) {
					this.open('user', username);
					opened = true;
				} else if (username === '') {
					this.open('user', null);
					opened = true;
				}
			}
		}

		if (isHashtag && !opened && this.onlyType.includes('hashtag')) {
			const hashtag = text.substring(hashtagIndex + 1);
			if (!hashtag.includes(' ')) {
				this.open('hashtag', hashtag);
				opened = true;
			}
		}

		if (isEmoji && !opened && this.onlyType.includes('emoji')) {
			const emoji = text.substring(emojiIndex + 1);
			// MISTEMS: スペース区切りで AND 検索できるよう、スペース 1 つでは閉じない。候補が 0 件でも閉じずに検索を続ける。
			// 開閉の条件は shouldOpenEmojiSuggestion を参照。設定 (実験的機能) でオフにしたときは、従来どおりスペースを含んだら閉じる
			// (全角スペースも閉じる。検索語の正規化で半角になり、AND 検索になってしまうため)
			const open = this.suggestion != null && this.currentType === 'emoji';
			if (!prefer.s['experimental.emojiAutocompleteAndSearch']) {
				if (!EMOJI_QUERY_SEPARATOR.test(emoji)) {
					this.open('emoji', emoji);
					opened = true;
				}
			} else if (shouldOpenEmojiSuggestion(emoji, {
				open,
				lastSearch: open ? this.lastEmojiSearch : null,
				composing,
				committed,
			})) {
				this.open('emoji', emoji);
				opened = true;
			}
		}

		if (isEmojiCompleteToUnicode && !opened && this.onlyType.includes('emoji')) {
			const emoji = text.substring(text.lastIndexOf(':', text.length - 2) + 1, text.length - 1);
			if (!emoji.includes(' ')) {
				this.open('emojiComplete', emoji);
				opened = true;
			}
		}

		if (isMfmTag && !opened && this.onlyType.includes('mfmTag')) {
			const mfmTag = text.substring(mfmTagIndex + 1);
			if (!mfmTag.includes(' ')) {
				this.open('mfmTag', mfmTag.replace('[', ''));
				opened = true;
			}
		}

		if (mfmParamMatch != null && !opened && this.onlyType.includes('mfmParam')) {
			this.open('mfmParam', {
				tag: mfmParamMatch[1],
				params: mfmParamMatch[2].split(','),
			});
			opened = true;
		}

		if (!opened) {
			this.close();
		}
	}

	/**
	 * サジェストを提示します。
	 */
	private async open<T extends keyof CompleteInfo>(type: T, q: CompleteInfo[T]['query']) {
		if (type !== this.currentType) {
			this.close();
		}
		if (this.opening) return;
		this.opening = true;
		this.currentType = type;

		//#region サジェストを表示すべき位置を計算
		const caretPosition = getCaretCoordinates(this.textarea, this.textarea.selectionStart ?? 0);

		const rect = this.textarea.getBoundingClientRect();

		const x = rect.left + caretPosition.left - this.textarea.scrollLeft;
		const y = rect.top + caretPosition.top - this.textarea.scrollTop;
		//#endregion

		if (this.suggestion) {
			this.suggestion.x.value = x;
			this.suggestion.y.value = y;
			this.suggestion.q.value = q;

			this.opening = false;
		} else {
			const _x = ref(x);
			const _y = ref(y);
			const _q = ref(q);

			const { dispose } = popup(defineAsyncComponent(() => import('@/components/MkAutocomplete.vue')), {
				textarea: this.textarea,
				close: this.close,
				commitComposition: this.commitComposition,
				type: type,
				//@ts-expect-error popupは今のところジェネリック型のコンポーネントに対応していない
				q: _q,
				x: _x,
				y: _y,
			}, {
				done: (res) => {
					this.complete(res);
				},
				emojiSearched: (res: { query: string; count: number }) => {
					this.lastEmojiSearch = res;
				},
			});

			this.suggestion = {
				q: _q,
				x: _x,
				y: _y,
				close: () => dispose(),
			};

			this.opening = false;
		}
	}

	/**
	 * サジェストを閉じます。
	 */
	private close() {
		if (this.suggestion == null) return;

		this.suggestion.close();
		this.suggestion = null;
		this.lastEmojiSearch = null;

		this.textarea.focus();
	}

	/**
	 * MISTEMS: IME で変換中なら、フォーカスを外して変換を確定させる。候補の上で指を離した時点 (pointerup) で MkAutocomplete から呼ぶ。
	 * iOS では候補をタップしても変換が続く。選んだとき (click) にフォーカスを外して置き換えても、キーボード側に変換中の文字が残り、
	 * 次に打った文字が消えたり入力できなくなったりする。確定を click より前のイベントで済ませておく。フォーカスは置き換えのときに close() で戻す
	 */
	private commitComposition() {
		if (!this.composing) return;
		this.textarea.blur();
	}

	/**
	 * オートコンプリートする
	 */
	private complete<T extends keyof CompleteInfo>(props: CompleteProps<T>) {
		this.close();

		const caret = Number(this.textarea.selectionStart);

		if (isCompleteType('user', props)) {
			const source = this.text;

			const before = source.substring(0, caret);
			const trimmedBefore = before.substring(0, before.lastIndexOf('@'));
			const after = source.substring(caret);

			const acct = props.value.host === null ? props.value.username : `${props.value.username}@${toASCII(props.value.host)}`;

			// 挿入
			this.text = `${trimmedBefore}@${acct} ${after}`;

			// キャレットを戻す
			nextTick(() => {
				this.textarea.focus();
				const pos = trimmedBefore.length + (acct.length + 2);
				this.textarea.setSelectionRange(pos, pos);
			});
		} else if (isCompleteType('hashtag', props)) {
			const source = this.text;

			const before = source.substring(0, caret);
			const trimmedBefore = before.substring(0, before.lastIndexOf('#'));
			const after = source.substring(caret);

			// 挿入
			this.text = `${trimmedBefore}#${props.value} ${after}`;

			// キャレットを戻す
			nextTick(() => {
				this.textarea.focus();
				const pos = trimmedBefore.length + (props.value.length + 2);
				this.textarea.setSelectionRange(pos, pos);
			});
		} else if (isCompleteType('emoji', props)) {
			const source = this.text;

			const before = source.substring(0, caret);
			const trimmedBefore = before.substring(0, before.lastIndexOf(':'));
			const after = source.substring(caret);

			// 挿入
			this.text = trimmedBefore + props.value + after;

			// キャレットを戻す
			nextTick(() => {
				this.textarea.focus();
				const pos = trimmedBefore.length + props.value.length;
				this.textarea.setSelectionRange(pos, pos);
			});
		} else if (isCompleteType('emojiComplete', props)) {
			const source = this.text;

			const before = source.substring(0, caret);
			const trimmedBefore = before.substring(0, before.lastIndexOf(':', before.length - 2));
			const after = source.substring(caret);

			// 挿入
			this.text = trimmedBefore + props.value + after;

			// キャレットを戻す
			nextTick(() => {
				this.textarea.focus();
				const pos = trimmedBefore.length + props.value.length;
				this.textarea.setSelectionRange(pos, pos);
			});
		} else if (isCompleteType('mfmTag', props)) {
			const source = this.text;

			const before = source.substring(0, caret);
			const trimmedBefore = before.substring(0, before.lastIndexOf('$'));
			const after = source.substring(caret);

			// 挿入
			this.text = `${trimmedBefore}$[${props.value} ]${after}`;

			// キャレットを戻す
			nextTick(() => {
				this.textarea.focus();
				const pos = trimmedBefore.length + (props.value.length + 3);
				this.textarea.setSelectionRange(pos, pos);
			});
		} else if (isCompleteType('mfmParam', props)) {
			const source = this.text;

			const before = source.substring(0, caret);
			const mfmParamMatch = MFM_PARAM_QUERY_REGEX.exec(before);
			// 引数部分 (`$[タグ名.` より後ろ) を置き換える
			const trimmedBefore = mfmParamMatch != null
				? before.substring(0, before.length - mfmParamMatch[2].length)
				: before;
			const after = source.substring(caret);

			// 挿入
			this.text = `${trimmedBefore}${props.value}${after}`;

			// キャレットを戻す
			nextTick(() => {
				this.textarea.focus();
				const pos = trimmedBefore.length + props.value.length;
				this.textarea.setSelectionRange(pos, pos);
			});
		}
	}
}
