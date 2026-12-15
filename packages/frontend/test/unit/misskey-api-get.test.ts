/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildGetQuery, getAllowedEndpoints, getRoutesOutsideEndpoints, timeBucketCacheKey } from '@/utility/misskey-api-get.js';

// happy-dom の環境では import.meta.url が file: の URL にならないので、dirname から求める
const endpointsDir = path.resolve(import.meta.dirname, '../../../backend/src/server/api/endpoints');
const apiServerServicePath = path.resolve(import.meta.dirname, '../../../backend/src/server/api/ApiServerService.ts');

// バックエンドのエンドポイントのソースから、meta に allowGet: true があるものの名前を集める
function listAllowGetEndpoints(dir: string, prefix = ''): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
		if (entry.isDirectory()) return listAllowGetEndpoints(path.join(dir, entry.name), `${prefix}${entry.name}/`);
		if (!entry.name.endsWith('.ts')) return [];
		const source = readFileSync(path.join(dir, entry.name), 'utf8');
		return /^\s*allowGet:\s*true/m.test(source) ? [`${prefix}${entry.name.slice(0, -'.ts'.length)}`] : [];
	});
}

describe('getAllowedEndpoints', () => {
	test('バックエンドで allowGet: true のエンドポイントと一致する', () => {
		expect([...getAllowedEndpoints].sort()).toEqual(listAllowGetEndpoints(endpointsDir).sort());
	});
});

describe('getRoutesOutsideEndpoints', () => {
	test('ApiServerService に GET を受け付けるルートとして書かれている', () => {
		const source = readFileSync(apiServerServicePath, 'utf8');
		for (const route of getRoutesOutsideEndpoints) {
			expect(source).toMatch(new RegExp(`method: \\[[^\\]]*'GET'[^\\]]*\\],\\s*url: '/${route}'`));
		}
	});
});

describe('buildGetQuery', () => {
	test('null と undefined のキーは送らない', () => {
		expect(buildGetQuery({ host: null, sort: '+notes', blocked: undefined })).toBe('?sort=%2Bnotes');
	});

	test('真偽値と数値は文字列にする', () => {
		expect(buildGetQuery({ limit: 30, detail: true, blocked: false })).toBe('?limit=30&detail=true&blocked=false');
	});

	test('キャッシュキーは最後に _v として付ける', () => {
		expect(buildGetQuery({ limit: 5 }, 'abc')).toBe('?limit=5&_v=abc');
		expect(buildGetQuery({}, '3-')).toBe('?_v=3-');
	});

	test('送るものがなければ ? を付けない', () => {
		expect(buildGetQuery({})).toBe('');
		expect(buildGetQuery({ host: null })).toBe('');
	});
});

describe('timeBucketCacheKey', () => {
	test('同じ区間の時刻は同じ値、次の区間は別の値になる', () => {
		const minute = 60 * 1000;
		expect(timeBucketCacheKey(minute, 10 * minute)).toBe(timeBucketCacheKey(minute, 10 * minute + minute - 1));
		expect(timeBucketCacheKey(minute, 10 * minute)).not.toBe(timeBucketCacheKey(minute, 11 * minute));
	});
});
