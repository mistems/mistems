/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { getHTMLElementOrNull } from '@/utility/get-dom-node-or-null.js';

type FocusTrapOptions = {
	zIndex: number;
	hasInteractionWithOtherFocusTrappedEls?: boolean;
};

const focusTrapElements = new Map<HTMLElement, number>();
const ignoreElements = [
	'script',
	'style',
];

// この属性を持つ要素は、モーダル等の focus trap が張られても inert にされない
// (通信切断の通知など、モーダルと無関係に常時操作できる必要があるオーバーレイ向け)
const IGNORE_FOCUS_TRAP_ATTR = 'data-ignore-focus-trap';

function shouldIgnoreForFocusTrap(el: HTMLElement): boolean {
	return ignoreElements.includes(el.tagName.toLowerCase()) || el.hasAttribute(IGNORE_FOCUS_TRAP_ATTR);
}

function containsFocusTrappedElements(el: HTMLElement): boolean {
	return Array.from(focusTrapElements.keys()).some((focusTrapElement) => {
		return el.contains(focusTrapElement);
	});
}

function getHighestZIndexElement(): { el: HTMLElement; zIndex: number; } | null {
	let highestZIndexElement: HTMLElement | null = null;
	let highestZIndex = -Infinity;

	focusTrapElements.forEach((zIndex, el) => {
		if (zIndex > highestZIndex) {
			highestZIndex = zIndex;
			highestZIndexElement = el;
		}
	});

	return highestZIndexElement == null ? null : {
		el: highestZIndexElement,
		zIndex: highestZIndex,
	};
}

function releaseFocusTrap(el: HTMLElement): void {
	focusTrapElements.delete(el);
	if (el.inert === true) {
		el.inert = false;
	}

	if (el.parentElement != null && el !== window.document.body) {
		const highestZIndexElement = getHighestZIndexElement();

		el.parentElement.childNodes.forEach((siblingNode) => {
			const siblingEl = getHTMLElementOrNull(siblingNode);
			if (!siblingEl) return;
			if (
				siblingEl !== el &&
				(
					highestZIndexElement == null ||
					siblingEl === highestZIndexElement.el ||
					siblingEl.contains(highestZIndexElement.el)
				)
			) {
				siblingEl.inert = false;
			} else if (
				highestZIndexElement != null &&
				siblingEl !== highestZIndexElement.el &&
				!siblingEl.contains(highestZIndexElement.el) &&
				!shouldIgnoreForFocusTrap(siblingEl)
			) {
				siblingEl.inert = true;
			} else {
				siblingEl.inert = false;
			}
		});
		releaseFocusTrap(el.parentElement);
	}
}

function applyFocusTrap(el: HTMLElement, hasInteractionWithOtherFocusTrappedEls: boolean): void {
	if (el.inert === true) {
		el.inert = false;
	}

	if (el.parentElement != null && el !== window.document.body) {
		el.parentElement.childNodes.forEach((siblingNode) => {
			const siblingEl = getHTMLElementOrNull(siblingNode);
			if (!siblingEl) return;
			if (
				siblingEl !== el &&
				(
					hasInteractionWithOtherFocusTrappedEls === false ||
					(!focusTrapElements.has(siblingEl) && !containsFocusTrappedElements(siblingEl))
				) &&
				!shouldIgnoreForFocusTrap(siblingEl)
			) {
				siblingEl.inert = true;
			}
		});
		applyFocusTrap(el.parentElement, hasInteractionWithOtherFocusTrappedEls);
	}
}

export function focusTrap(el: HTMLElement, { zIndex, hasInteractionWithOtherFocusTrappedEls = false }: FocusTrapOptions): { release: () => void; } {
	const highestZIndexElement = getHighestZIndexElement();

	if (highestZIndexElement != null && zIndex < highestZIndexElement.zIndex) {
		// Keep the lower layer registered so it can become active when the higher layer is released.
		focusTrapElements.set(el, zIndex);
		applyFocusTrap(highestZIndexElement.el, hasInteractionWithOtherFocusTrappedEls);
	} else {
		applyFocusTrap(el, hasInteractionWithOtherFocusTrappedEls);
		focusTrapElements.set(el, zIndex);
	}

	return {
		release: () => {
			releaseFocusTrap(el);
		},
	};
}
