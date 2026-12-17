/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * クエリを発行した処理の名前 (例: `API: notes/timeline`、`Queue: System: cleanRemoteNotes`) を、
 * TypeORM のロガーまで運ぶための入れ物です。
 * TypeORM のロガーには呼び出し元の情報が渡らないため、入口で詰めておいた名前をここから読みます。
 */
export const queryLogContext = new AsyncLocalStorage<string>();

/** `fn` の中 (非同期の続きも含む) で発行されたクエリに、`context` を呼び出し元として付けます。 */
export function runWithQueryLogContext<T>(context: string, fn: () => T): T {
	return queryLogContext.run(context, fn);
}
