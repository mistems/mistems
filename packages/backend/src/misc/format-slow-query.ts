/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/*
 * スロークエリのログを 1 行の要約にする。
 *
 * TypeORM が組み立てる SQL は、SELECT 句の列の一覧 ("note"."id" AS "note_id", ...) が大半を占め、
 * WHERE 句には (SELECT ... FROM ...) 形のサブクエリが多数並ぶ。
 * そこで、括弧の対応を数えながら次のように縮める。SQL パーサーは使わない。
 *
 * - 識別子の二重引用符を外し、"note" "note" のように表名と同じ別名を 1 つにする
 * - 最上位の SELECT 句・RETURNING 句の列の一覧が長ければ <N columns> にする
 * - 括弧の中のサブクエリは (SELECT … FROM 表名, ...) に畳む
 * - 括弧の中の長い列挙 (INSERT の列名や VALUES) は (<N items>) に畳む
 * - 文字列のリテラルは先頭だけ残す
 *
 * FROM・JOIN・WHERE・GROUP BY・ORDER BY・LIMIT はそのまま残る。
 * 括弧の対応が取れないなど、想定外の形のときは、生の SQL を先頭だけ出す。
 */

const MAX_SQL_LENGTH = 2000;
const FALLBACK_SQL_LENGTH = 1000;
const MAX_SELECT_LIST_LENGTH = 80;
const MIN_LIST_ITEMS_TO_COLLAPSE = 5;
const MIN_LIST_LENGTH_TO_COLLAPSE = 40;
const MAX_SUBQUERY_TABLES = 4;
const MAX_LITERAL_LENGTH = 24;
const MAX_PARAM_STRING_LENGTH = 24;
const MAX_PARAM_ARRAY_ITEMS = 3;
const MAX_PARAMS = 10;

class UnexpectedSqlError extends Error {}

function truncate(s: string, max: number): string {
	const chars = Array.from(s);
	return chars.length > max ? chars.slice(0, max).join('') + '…' : s;
}

/** `sql[start]` の引用符で始まる文字列・識別子の終わり (閉じ引用符の次) の位置を返す。`''` / `""` は引用符そのものとして読む。 */
function skipQuoted(sql: string, start: number): number {
	const quote = sql[start];
	let i = start + 1;
	while (i < sql.length) {
		if (sql[i] === quote) {
			if (sql[i + 1] === quote) {
				i += 2;
				continue;
			}
			return i + 1;
		}
		i++;
	}
	throw new UnexpectedSqlError('unterminated quote');
}

/** 括弧の外にある `,` で区切った要素の数を返す。 */
function countTopLevelItems(s: string): number {
	let depth = 0;
	let items = 1;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '\'') {
			i = skipQuoted(s, i) - 1;
		} else if (c === '(') {
			depth++;
		} else if (c === ')') {
			depth--;
		} else if (c === ',' && depth === 0) {
			items++;
		}
	}
	return items;
}

/** 括弧の外で、`pattern` に当たる最初の箇所を `from` 以降から探す。`pattern` は sticky (`y`) であること。 */
function findTopLevel(s: string, pattern: RegExp, from: number): { start: number; end: number } | null {
	let depth = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (c === '\'') {
			i = skipQuoted(s, i) - 1;
			continue;
		}
		if (c === '(') {
			depth++;
			continue;
		}
		if (c === ')') {
			depth--;
			continue;
		}
		if (depth !== 0 || i < from) continue;
		if (i > 0 && /\w/.test(s[i - 1])) continue;
		pattern.lastIndex = i;
		if (pattern.test(s)) return { start: i, end: pattern.lastIndex };
	}
	return null;
}

function tablesIn(rawSql: string): string[] {
	const tables: string[] = [];
	for (const m of rawSql.replaceAll('"', '').matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_][\w.]*)/gi)) {
		if (!tables.includes(m[1])) tables.push(m[1]);
	}
	return tables;
}

function summarizeSubquery(rawSql: string): string {
	const keyword = (/^[\s(]*(\w+)/.exec(rawSql)?.[1] ?? 'SELECT').toUpperCase();
	const tables = tablesIn(rawSql);
	if (tables.length === 0) return `(${keyword} …)`;
	const shown = tables.slice(0, MAX_SUBQUERY_TABLES).join(', ') + (tables.length > MAX_SUBQUERY_TABLES ? ', …' : '');
	return `(${keyword} … FROM ${shown})`;
}

/**
 * `sql[start]` から読み、引用符と括弧を処理した文字列を返す。
 * `nested` のときは対応する `)` で止まり、その次の位置を `end` に返す。
 */
function summarizeSegment(sql: string, start: number, nested: boolean): { text: string; end: number } {
	let out = '';
	let i = start;
	while (i < sql.length) {
		const c = sql[i];
		if (c === '\'') {
			const end = skipQuoted(sql, i);
			const body = sql.slice(i + 1, end - 1).replaceAll('\'\'', '\'');
			out += `'${truncate(body, MAX_LITERAL_LENGTH).replaceAll('\'', '\'\'')}'`;
			i = end;
		} else if (c === '"') {
			const end = skipQuoted(sql, i);
			out += sql.slice(i + 1, end - 1).replaceAll('""', '"');
			i = end;
		} else if (c === '(') {
			const inner = summarizeSegment(sql, i + 1, true);
			const raw = sql.slice(i + 1, inner.end - 1);
			const innerText = inner.text.trim();
			if (/^[\s(]*(SELECT|WITH|VALUES)\b/i.test(raw)) {
				out += summarizeSubquery(raw);
			} else {
				const items = countTopLevelItems(innerText);
				out += (items >= MIN_LIST_ITEMS_TO_COLLAPSE && innerText.length > MIN_LIST_LENGTH_TO_COLLAPSE)
					? `(<${items} items>)`
					: `(${innerText})`;
			}
			i = inner.end;
		} else if (c === ')') {
			if (!nested) throw new UnexpectedSqlError('unbalanced parenthesis');
			return { text: out, end: i + 1 };
		} else if (/\s/.test(c)) {
			if (!out.endsWith(' ')) out += ' ';
			i++;
		} else {
			out += c;
			i++;
		}
	}
	if (nested) throw new UnexpectedSqlError('unbalanced parenthesis');
	return { text: out, end: i };
}

/** 最上位の SELECT 句と RETURNING 句の列の一覧が長ければ、`<N columns>` に置き換える。 */
function collapseColumnLists(s: string): string {
	let result = s;
	let from = 0;
	for (;;) {
		const select = findTopLevel(result, /SELECT (DISTINCT )?/iy, from);
		if (select == null) break;
		const listStart = select.end;
		const listEnd = findTopLevel(result, /FROM /iy, listStart)?.start ?? result.length;
		const list = result.slice(listStart, listEnd).trim();
		if (list.length > MAX_SELECT_LIST_LENGTH) {
			const replacement = `<${countTopLevelItems(list)} columns> `;
			result = result.slice(0, listStart) + replacement + result.slice(listEnd);
			from = listStart + replacement.length;
		} else {
			from = listEnd;
		}
	}

	const returning = findTopLevel(result, /RETURNING /iy, 0);
	if (returning != null) {
		const listStart = returning.end;
		const list = result.slice(listStart).trim();
		if (list.length > MAX_SELECT_LIST_LENGTH) {
			result = result.slice(0, listStart) + `<${countTopLevelItems(list)} columns>`;
		}
	}
	return result;
}

/** SQL を、列の一覧とサブクエリを畳んだ 1 行にする。想定外の形のときは生の SQL を先頭だけ返す。 */
export function summarizeSql(sql: string): string {
	try {
		let s = summarizeSegment(sql, 0, false).text.trim();
		// TypeORM は表名と同じ別名を付ける ("note" "note")。引用符を外したあとで 1 つにする
		s = s.replace(/\b([A-Za-z_]\w*) \1\b/g, '$1');
		s = collapseColumnLists(s);
		return truncate(s, MAX_SQL_LENGTH);
	} catch (err) {
		if (!(err instanceof UnexpectedSqlError)) throw err;
		return truncate(sql.replace(/\s+/g, ' ').trim(), FALLBACK_SQL_LENGTH);
	}
}

function summarizeParameter(param: unknown, depth = 0): string {
	if (param === null) return 'null';
	if (param === undefined) return 'undefined';
	if (param instanceof Date) return JSON.stringify(param.toISOString());
	if (typeof param === 'string') return JSON.stringify(truncate(param, MAX_PARAM_STRING_LENGTH));
	if (typeof param === 'number' || typeof param === 'boolean' || typeof param === 'bigint') return String(param);
	if (Buffer.isBuffer(param)) return `<Buffer ${param.length} bytes>`;
	if (Array.isArray(param)) {
		if (depth > 0) return `<array ${param.length}>`;
		const shown = param.slice(0, MAX_PARAM_ARRAY_ITEMS).map(p => summarizeParameter(p, depth + 1));
		if (param.length > MAX_PARAM_ARRAY_ITEMS) shown.push(`…(${param.length} items)`);
		return `[${shown.join(',')}]`;
	}
	return '<object>';
}

/** パラメータを、長い文字列や配列を切り詰めた 1 行にする。利用者の入力が丸ごとログに残らないようにするため。 */
export function summarizeParameters(parameters: readonly unknown[] | undefined): string {
	if (parameters == null || parameters.length === 0) return '[]';
	const shown = parameters.slice(0, MAX_PARAMS).map(p => summarizeParameter(p));
	if (parameters.length > MAX_PARAMS) shown.push(`…(${parameters.length} params)`);
	return `[${shown.join(',')}]`;
}

export function formatSlowQueryLog(opts: {
	time: number;
	query: string;
	parameters?: readonly unknown[];
	context?: string;
	replicationMode?: string;
}): string {
	const replication = opts.replicationMode ? ` [${opts.replicationMode}]` : '';
	return `slow query ${Math.round(opts.time)}ms [${opts.context ?? 'unknown'}]${replication} ${summarizeSql(opts.query)} -- params: ${summarizeParameters(opts.parameters)}`;
}
