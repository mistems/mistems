/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { formatSlowQueryLog, summarizeParameters, summarizeSql } from '@/misc/format-slow-query.js';
import { queryLogContext, runWithQueryLogContext } from '@/misc/query-log-context.js';

// 本番のログに出た形を元にした例。値は置き換えてある

const noteColumns = ['id', 'replyId', 'renoteId', 'text', 'cw', 'userId', 'visibility', 'fileIds'];
const userColumns = ['id', 'username', 'host', 'name', 'avatarUrl'];
const selectColumns = (alias: string, columns: string[]) => columns.map(c => `"${alias}"."${c}" AS "${alias}_${c}"`).join(', ');

describe('summarizeSql', () => {
	test('タイムライン: 列の一覧とサブクエリを畳み、JOIN と WHERE を残す', () => {
		const sql = `SELECT ${selectColumns('note', noteColumns)}, ${selectColumns('user', userColumns)}, ${selectColumns('reply', noteColumns)}, ${selectColumns('renote', noteColumns)} ` +
			'FROM "note" "note" ' +
			'INNER JOIN "user" "user" ON "user"."id"="note"."userId" ' +
			'LEFT JOIN "note" "reply" ON "reply"."id"="note"."replyId" ' +
			'LEFT JOIN "note" "renote" ON "renote"."id"="note"."renoteId" ' +
			'WHERE "note"."id" < $1 ' +
			'AND ("note"."userId" IN (SELECT "following"."followeeId" FROM "following" "following" WHERE "following"."followerId" = $2) OR "note"."userId" = $3) ' +
			'AND ("note"."visibility" = \'public\' OR "note"."visibility" = \'home\') ' +
			'AND "note"."userId" NOT IN (SELECT "muting"."muteeId" FROM "muting" "muting" WHERE "muting"."muterId" = $4) ' +
			'AND NOT EXISTS (SELECT 1 FROM "renote_muting" "renote_muting" WHERE "renote_muting"."muterId" = $5 AND "renote_muting"."muteeId" = "note"."userId") ' +
			'AND "note"."channelId" IS NULL ' +
			'ORDER BY "note"."id" DESC LIMIT 10';

		expect(summarizeSql(sql)).toBe(
			'SELECT <29 columns> FROM note ' +
			'INNER JOIN user ON user.id=note.userId ' +
			'LEFT JOIN note reply ON reply.id=note.replyId ' +
			'LEFT JOIN note renote ON renote.id=note.renoteId ' +
			'WHERE note.id < $1 ' +
			'AND (note.userId IN (SELECT … FROM following) OR note.userId = $3) ' +
			'AND (note.visibility = \'public\' OR note.visibility = \'home\') ' +
			'AND note.userId NOT IN (SELECT … FROM muting) ' +
			'AND NOT EXISTS (SELECT … FROM renote_muting) ' +
			'AND note.channelId IS NULL ' +
			'ORDER BY note.id DESC LIMIT 10',
		);
	});

	test('hashtags/list: GROUP BY と ORDER BY と LIMIT を残す', () => {
		const tagColumns = ['id', 'name', 'mentionedUserIds', 'mentionedUsersCount', 'mentionedLocalUserIds', 'mentionedLocalUsersCount', 'attachedUserIds', 'attachedUsersCount', 'attachedLocalUserIds', 'attachedLocalUsersCount'];
		const sql = `SELECT ${selectColumns('tag', tagColumns)} FROM "hashtag" "tag" WHERE "tag"."attachedLocalUsersCount" != 0 GROUP BY "tag"."id" ORDER BY "tag"."mentionedLocalUsersCount" DESC LIMIT 30 OFFSET 0`;

		expect(summarizeSql(sql)).toBe('SELECT <10 columns> FROM hashtag tag WHERE tag.attachedLocalUsersCount != 0 GROUP BY tag.id ORDER BY tag.mentionedLocalUsersCount DESC LIMIT 30 OFFSET 0');
	});

	test('notes/search (pgroonga): 検索の演算子を残す', () => {
		const sql = `SELECT ${selectColumns('note', noteColumns)}, ${selectColumns('user', userColumns)} ` +
			'FROM "note" "note" INNER JOIN "user" "user" ON "user"."id"="note"."userId" ' +
			'WHERE "note"."id" < $1 AND "note"."text" &@~ $2 AND "note"."visibility" = \'public\' ' +
			'ORDER BY "note"."id" DESC LIMIT 10';

		expect(summarizeSql(sql)).toBe('SELECT <13 columns> FROM note INNER JOIN user ON user.id=note.userId WHERE note.id < $1 AND note.text &@~ $2 AND note.visibility = \'public\' ORDER BY note.id DESC LIMIT 10');
	});

	test('リモートノートの掃除 (WITH RECURSIVE): CTE の中身を畳み、本体の JOIN と GROUP BY を残す', () => {
		const removable = 'note."id" < $2 AND note."clippedCount" = 0 AND note."pageCount" = 0 AND note."userHost" IS NOT NULL ' +
			'AND NOT EXISTS (SELECT 1 FROM user_note_pining WHERE "noteId" = note."id") ' +
			'AND NOT EXISTS (SELECT 1 FROM note_favorite WHERE "noteId" = note."id") ' +
			'AND NOT EXISTS (SELECT 1 FROM note_reaction INNER JOIN "user" ON note_reaction."userId" = "user".id WHERE note_reaction."noteId" = note."id" AND "user"."host" IS NULL)';
		const sql = 'WITH RECURSIVE "candidate_notes" AS (((SELECT "base".* FROM (' +
			'SELECT note."id" AS "id", note."replyId" AS "replyId", note."renoteId" AS "renoteId", note."id" AS "rootId", TRUE AS "isRemovable", TRUE AS "isBase" ' +
			`FROM "note" "note" WHERE note."id" > $1 AND ${removable} AND ("note"."replyId" IS NULL AND "note"."renoteId" IS NULL) ORDER BY "note"."id" ASC LIMIT 100` +
			') AS "base") UNION ' +
			`SELECT "note"."id" AS "id", note."replyId" AS "replyId", note."renoteId" AS "renoteId", parent."rootId" AS "rootId", ${removable} AS "isRemovable", FALSE AS "isBase" ` +
			'FROM "note" "note" INNER JOIN "candidate_notes" "parent" ON parent."id" = note."replyId" OR parent."id" = note."renoteId" WHERE parent."isRemovable" = TRUE)) ' +
			'SELECT "candidate_notes"."id" AS "id", unremovable."id" IS NULL AS "isRemovable", BOOL_OR("candidate_notes"."isBase") AS "isBase" ' +
			'FROM "candidate_notes" "candidate_notes" LEFT JOIN "candidate_notes" "unremovable" ON unremovable."rootId" = "candidate_notes"."rootId" AND unremovable."isRemovable" = FALSE ' +
			'GROUP BY "candidate_notes"."id", unremovable."id" IS NULL';

		expect(summarizeSql(sql)).toBe(
			'WITH RECURSIVE candidate_notes AS (SELECT … FROM note, user_note_pining, note_favorite, note_reaction, …) ' +
			'SELECT <3 columns> FROM candidate_notes LEFT JOIN candidate_notes unremovable ON unremovable.rootId = candidate_notes.rootId AND unremovable.isRemovable = FALSE ' +
			'GROUP BY candidate_notes.id, unremovable.id IS NULL',
		);
	});

	test('notes チャートの COUNT: 短い SELECT 句はそのまま残す', () => {
		const sql = 'SELECT COUNT(1) AS "cnt" FROM "note" "MiNote" WHERE (("MiNote"."userId" = $1) AND ("MiNote"."channelId" = $2))';

		expect(summarizeSql(sql)).toBe('SELECT COUNT(1) AS cnt FROM note MiNote WHERE ((MiNote.userId = $1) AND (MiNote.channelId = $2))');
	});

	test('INSERT: 列名と VALUES の長い列挙を畳む', () => {
		const columns = ['id', 'replyId', 'renoteId', 'threadId', 'text', 'name', 'cw', 'userId', 'localOnly', 'visibility', 'uri', 'url', 'fileIds', 'tags'];
		const sql = `INSERT INTO "note"(${columns.map(c => `"${c}"`).join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING "localOnly", "renoteCount", "repliesCount", "clippedCount", "pageCount", "reactions", "fileIds", "emojis", "tags"`;

		expect(summarizeSql(sql)).toBe('INSERT INTO note(<14 items>) VALUES (<14 items>) RETURNING <9 columns>');
	});

	test('短い IN の列挙は畳まない', () => {
		expect(summarizeSql('SELECT "id" FROM "user" WHERE "id" IN ($1, $2, $3, $4, $5)')).toBe('SELECT id FROM user WHERE id IN ($1, $2, $3, $4, $5)');
	});

	test('長い文字列のリテラルは先頭だけ残す', () => {
		expect(summarizeSql('SELECT "id" FROM "note" WHERE "text" = \'0123456789abcdefghijklmnopqrstuvwxyz\' AND "cw" = \'it\'\'s\''))
			.toBe('SELECT id FROM note WHERE text = \'0123456789abcdefghijklmn…\' AND cw = \'it\'\'s\'');
	});

	test('リテラルの中の括弧やキーワードは数えない', () => {
		expect(summarizeSql('SELECT "id" FROM "note" WHERE "text" = \'(FROM\' ORDER BY "id"')).toBe('SELECT id FROM note WHERE text = \'(FROM\' ORDER BY id');
	});

	test('括弧の対応が取れないときは、生の SQL を空白を詰めて出す', () => {
		expect(summarizeSql('SELECT ("id"\n  FROM "note"')).toBe('SELECT ("id" FROM "note"');
	});

	test('長すぎる結果は切り詰める', () => {
		const sql = 'UPDATE "note" SET "reactions" = ' + Array.from({ length: 200 }, (_, i) => `jsonb_set("reactions", ARRAY[$${i}], '1')`).join(' || ') + ' WHERE "id" = $999';
		const result = summarizeSql(sql);
		expect(Array.from(result).length).toBe(2001);
		expect(result.endsWith('…')).toBe(true);
	});
});

describe('summarizeParameters', () => {
	test('長い文字列と配列を切り詰める', () => {
		expect(summarizeParameters([
			'abcdefghij',
			'この文字列は利用者が書いた本文の例で、二十四文字より長いので切り詰められる',
			null,
			false,
			42,
			new Date('2026-12-18T00:00:00.000Z'),
			['a', 'b', 'c', 'd', 'e'],
			[['nested']],
		])).toBe('["abcdefghij","この文字列は利用者が書いた本文の例で、二十四文字…",null,false,42,"2026-12-18T00:00:00.000Z",["a","b","c",…(5 items)],[<array 1>]]');
	});

	test('パラメータが多ければ先頭の 10 個だけ出す', () => {
		expect(summarizeParameters(Array.from({ length: 12 }, (_, i) => i))).toBe('[0,1,2,3,4,5,6,7,8,9,…(12 params)]');
	});

	test('パラメータがないとき', () => {
		expect(summarizeParameters(undefined)).toBe('[]');
		expect(summarizeParameters([])).toBe('[]');
	});
});

describe('formatSlowQueryLog', () => {
	test('実行時間・呼び出し元・SQL・パラメータを 1 行にする', () => {
		expect(formatSlowQueryLog({
			time: 512.4,
			query: 'SELECT COUNT(1) AS "cnt" FROM "user" "MiUser" WHERE "MiUser"."lastActiveDate" > $1',
			parameters: ['2026-12-18T00:00:00.000Z'],
			context: 'API: stats',
		})).toBe('slow query 512ms [API: stats] SELECT COUNT(1) AS cnt FROM user MiUser WHERE MiUser.lastActiveDate > $1 -- params: ["2026-12-18T00:00:00.000Z"]');
	});

	test('呼び出し元が分からないときは unknown、レプリケーションのモードがあれば付ける', () => {
		expect(formatSlowQueryLog({ time: 301, query: 'SELECT 1', replicationMode: 'slave' }))
			.toBe('slow query 301ms [unknown] [slave] SELECT 1 -- params: []');
	});
});

describe('queryLogContext', () => {
	test('await をまたいでも、runWithQueryLogContext で渡した名前を読める', async () => {
		const seen = await runWithQueryLogContext('Queue: System: cleanRemoteNotes', async () => {
			await new Promise(resolve => setTimeout(resolve, 1));
			return queryLogContext.getStore();
		});
		expect(seen).toBe('Queue: System: cleanRemoteNotes');
		expect(queryLogContext.getStore()).toBeUndefined();
	});
});
