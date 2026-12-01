# API の GET 対応と CDN キャッシュ 実装手順

> **実装する人へ:** superpowers:subagent-driven-development (推奨) か superpowers:executing-plans を使い、タスクを 1 つずつ進めること。手順はチェックボックス (`- [ ]`) で管理する。

**目的:** 閲覧者によって結果が変わらないエンドポイントを、Web クライアントから GET で呼び、CDN にキャッシュさせる。

**方針:** 上流の `allowGet` / `cacheSec` と `misskeyApiGet` を使う。misskey-js と paramDef は変えず、型の食い違いはフロントの `misskeyApiGet` で吸収する。キャッシュキーは paramDef にないクエリ `_v` で送る。

**技術:** NestJS + Fastify (backend)、Vue 3 + vitest (frontend)、misskey-js の型

**計画書:** [2026-12-01-APIのGET対応とCDNキャッシュ.md](./2026-12-01-APIのGET対応とCDNキャッシュ.md)。この手順書は計画書に従う。両方を読んでから始めること。

## 全体の制約

- 作業する worktree は `/Users/riin/workspace/misskey-worktrees/feat/api-get-cdn`、ブランチは `feat/api-get-cdn` (`perf/emojis-cache` の上に積んである)
- `packages/backend/` を触る前に `working-on-backend` スキルを、`packages/frontend/` を触る前に `working-on-frontend` スキルを読む
- コミットの前に `shipping-misskey-change` スキルのチェックを通す
- 新しい `.ts` ファイルには SPDX ヘッダー (`SPDX-FileCopyrightText: syuilo and misskey-project` / `SPDX-License-Identifier: AGPL-3.0-only`) を付ける。`node scripts/check-spdx.mjs` で確かめる
- paramDef と misskey-js (`packages/misskey-js/`) は変えない。`packages/misskey-js/src/autogen/` に差分が出たら、どこかが間違っている
- `ApiCallService.ts` と `ApiServerService.ts` は変えない
- キャッシュキーのクエリ名は `_v`
- `cacheSec` の値: `meta` は `60`、`stats` は `60 * 10`、`hashtags/list` は `60 * 5`
- 管理画面 (`pages/admin/`) と `clear-cache.ts`、`_error_.vue` の呼び出しは POST のまま残す
- コミットメッセージは日本語で書き、末尾に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` を付ける。他リポジトリの PR / Issue への参照 (`#123` など) は書かない
- ホストで `pnpm dev` を実行しない。開発サーバーは `orb-dev-server` スキルを使う

## レビューで見るべき点

どのタスクのテストも直接には確かめないが、利用者に影響しやすい入力と状況を挙げる。それぞれのテストを担当するタスクに入れてある。

1. 数秒〜数分ごとに再取得する呼び出し (ステータスバーの連合の表示など) が、`cacheSec: 3600` のキャッシュから 1 時間古い結果を受け取り続けないこと → タスク 2 の `timeBucketCacheKey` のテストと、タスク 5 の確認
2. `host: null` のような `null` のパラメータが、文字列の `"null"` として送られないこと → タスク 2 の `buildGetQuery` のテスト
3. カスタム絵文字が 1 つもない (`lastUpdatedAt` が `null`) サーバーでも、絵文字の一覧を取れること → タスク 3 のテスト
4. 管理画面で設定を保存した直後に、CDN やブラウザのキャッシュから古い meta が返らないこと → タスク 4 のテスト
5. ログイン中のユーザーがトークン付きで GET したとき、応答が `public` にならず、CDN に載らないこと → タスク 1 の e2e テスト

---

### タスク 1: バックエンドで meta / stats / hashtags/list を GET に対応させる

**ファイル:**
- 変更: `packages/backend/src/server/api/endpoints/meta.ts` (`export const meta` のブロック)
- 変更: `packages/backend/src/server/api/endpoints/stats.ts` (`export const meta` のブロック)
- 変更: `packages/backend/src/server/api/endpoints/hashtags/list.ts` (`export const meta` のブロック)
- テスト: `packages/backend/test/e2e/api.ts`

**インターフェース:**
- 使うもの: 上流の `IEndpointMeta.allowGet` / `cacheSec`
- 後のタスクに渡すもの: `meta`、`stats`、`hashtags/list` が GET を受け付けること

- [ ] **手順 1: `working-on-backend` スキルを読む**

- [ ] **手順 2: 失敗するテストを書く**

`packages/backend/test/e2e/api.ts` の `describe('API', () => {` の中、最後の `describe` のあとに足す。`relativeFetch` はすでに import されている。

```ts
	describe('GET でのリクエスト', () => {
		test('allowGet のエンドポイントはトークンなしの GET で public なキャッシュを許す', async () => {
			// paramDef にない _v (クライアントのキャッシュキー) があっても弾かない
			const res = await relativeFetch('api/meta?detail=true&_v=abc');
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.headers.get('cache-control'), 'public, max-age=60');
			const body = await res.json() as { version: unknown };
			assert.strictEqual(typeof body.version, 'string');
		});

		test('トークン付きの GET は public にしない', async () => {
			const res = await relativeFetch('api/meta?detail=true', {
				headers: { Authorization: `Bearer ${alice.token}` },
			});
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.headers.get('cache-control'), 'private, max-age=0, must-revalidate');
		});

		test('stats は GET で呼べる', async () => {
			const res = await relativeFetch('api/stats');
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.headers.get('cache-control'), 'public, max-age=600');
		});

		test('hashtags/list は GET で呼べ、真偽値と数値のクエリを解釈する', async () => {
			const res = await relativeFetch('api/hashtags/list?sort=%2BattachedLocalUsers&attachedToLocalUserOnly=true&limit=5');
			assert.strictEqual(res.status, 200);
			assert.strictEqual(res.headers.get('cache-control'), 'public, max-age=300');
			assert.ok(Array.isArray(await res.json()));
		});
	});
```

- [ ] **手順 3: テストが失敗することを確かめる**

e2e テストには `.config/test.yml` と、テスト用の DB・Redis が必要である。ホストにポートを公開しないよう、ポートを外す上書きファイルを使って起動する。

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn
[ -f .config/test.yml ] || cp .github/misskey/test.yml .config/test.yml
```

`.config/test.yml` の `db.host` を `dbtest.api-get-cdn-test.orb.local`、`db.port` を `5432`、`redis.host` を `redistest.api-get-cdn-test.orb.local`、`redis.port` を `6379` にする (`.config/` は git 管理外)。上書きファイル `<scratchpad>/test-noports.yml` を次の内容で作る。

```yaml
services:
  redistest:
    ports: !reset []
  dbtest:
    ports: !reset []
```

```bash
docker compose -p api-get-cdn-test -f packages/backend/test/compose.yml -f <scratchpad>/test-noports.yml up -d dbtest redistest
cd packages/backend && pnpm build:e2e && npx vitest run --config vitest.config.e2e.ts test/e2e/api.ts -t 'GET でのリクエスト'
```

期待する結果: `meta` / `stats` / `hashtags/list` の 3 件が 405 で失敗する (トークン付きの 1 件も 405 で失敗する)。

- [ ] **手順 4: 実装する**

`meta.ts` の `export const meta` で、`requireCredential: false,` の次に足す。

```ts
	allowGet: true,
	cacheSec: 60,
```

`stats.ts` の `export const meta` で、`requireCredential: false,` の次に足す (なければ `tags` の次)。

```ts
	allowGet: true,
	cacheSec: 60 * 10,
```

`hashtags/list.ts` の `export const meta` で、`requireCredential: false,` の次に足す (なければ `tags` の次)。

```ts
	allowGet: true,
	cacheSec: 60 * 5,
```

- [ ] **手順 5: テストが通ることを確かめる**

```bash
cd packages/backend && pnpm build:e2e && npx vitest run --config vitest.config.e2e.ts test/e2e/api.ts -t 'GET でのリクエスト'
```

期待する結果: 4 件とも PASS。

- [ ] **手順 6: misskey-js の autogen に差分が出ないことを確かめる**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn
[ -f .config/default.yml ] || cp .config/example.yml .config/default.yml
pnpm build-misskey-js-with-types
git status --short packages/misskey-js
```

期待する結果: 何も表示されない。差分が出たら、生成器が `get` を読むようになっていないか (`packages/misskey-js/generator/src/generator.ts`) を確かめ、理由を調べるまで先に進まない。

- [ ] **手順 7: lint を実行してコミットする**

```bash
cd packages/backend && npx eslint --quiet src/server/api/endpoints/meta.ts src/server/api/endpoints/stats.ts src/server/api/endpoints/hashtags/list.ts test/e2e/api.ts
cd ../.. && git add packages/backend/src/server/api/endpoints/meta.ts packages/backend/src/server/api/endpoints/stats.ts packages/backend/src/server/api/endpoints/hashtags/list.ts packages/backend/test/e2e/api.ts
git commit -m "feat(backend): meta・stats・hashtags/list を GET でも受け付け、CDN にキャッシュさせる

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### タスク 2: フロントの GET 用の型とクエリの組み立て

**ファイル:**
- 作成: `packages/frontend/src/utility/misskey-api-get.ts`
- 変更: `packages/frontend/src/utility/misskey-api.ts` (`misskeyApiGet` の型引数・引数・URL の組み立て)
- テスト: `packages/frontend/test/unit/misskey-api-get.test.ts`

**インターフェース:**
- 使うもの: タスク 1 で GET 対応にした `meta` / `stats` / `hashtags/list`
- 後のタスクに渡すもの:
  - `misskeyApiGet<ResT, E extends GetAllowedEndpoint, P>(endpoint: E, data?: P, opts?: { cacheKey?: string }): Promise<...>` (`@/utility/misskey-api.js`)
  - `timeBucketCacheKey(intervalMs: number, now?: number): string` (`@/utility/misskey-api-get.js`)

- [ ] **手順 1: `working-on-frontend` スキルを読む**

- [ ] **手順 2: 失敗するテストを書く**

`packages/frontend/test/unit/misskey-api-get.test.ts` を作る。

```ts
/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { buildGetQuery, getAllowedEndpoints, timeBucketCacheKey } from '@/utility/misskey-api-get.js';

const endpointsDir = fileURLToPath(new URL('../../../backend/src/server/api/endpoints/', import.meta.url));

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
```

- [ ] **手順 3: テストが失敗することを確かめる**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn/packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/misskey-api-get.test.ts
```

期待する結果: `@/utility/misskey-api-get.js` が見つからずに失敗する。

- [ ] **手順 4: `misskey-api-get.ts` を作る**

`getAllowedEndpoints` の中身は、手順 2 のテストの `listAllowGetEndpoints` の結果と一致させる。下の一覧は、タスク 1 のあとに `perf/emojis-cache` の上で調べたものである。テストが一致しないと言ったら、バックエンドの側を正として直す。

```ts
/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';

/**
 * バックエンドで meta.allowGet: true のエンドポイント。
 * misskey-js の型には GET を受け付けるかどうかの情報がないので、ここに持つ。
 * test/unit/misskey-api-get.test.ts がバックエンドのソースと突き合わせる。
 */
export const getAllowedEndpoints = [
	'bubble-game/ranking',
	'charts/active-users',
	'charts/ap-request',
	'charts/drive',
	'charts/federation',
	'charts/instance',
	'charts/notes',
	'charts/user/drive',
	'charts/user/following',
	'charts/user/notes',
	'charts/user/pv',
	'charts/user/reactions',
	'charts/users',
	'emoji',
	'emojis',
	'federation/instances',
	'federation/stats',
	'fetch-rss',
	'get-online-users-count',
	'hashtags/list',
	'hashtags/trend',
	'meta',
	'notes/featured',
	'retention',
	'server-info',
	'stats',
	'users/featured-notes',
] as const satisfies readonly (keyof Misskey.Endpoints)[];

export type GetAllowedEndpoint = typeof getAllowedEndpoints[number];

/** GET のクエリで送れる値。配列とオブジェクトはバックエンドで元の型に戻せないので送らない */
export type GetSafeValue = string | number | boolean | null | undefined;
export type GetSafeParams = Record<string, GetSafeValue>;

/** キャッシュキーを載せるクエリの名前。エンドポイントの paramDef にはなく、エンドポイントは読まない */
export const CACHE_KEY_PARAM = '_v';

/**
 * GET のクエリ文字列 (先頭の ? を含む) を作る。
 * null と undefined は送らない。送ると文字列の "null" や "undefined" として届くためである。
 * 送るものがなければ空の文字列を返し、CDN のキャッシュキーを 1 つにそろえる。
 */
export function buildGetQuery(data: GetSafeParams, cacheKey?: string): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(data)) {
		if (value == null) continue;
		query.append(key, String(value));
	}
	if (cacheKey != null) query.append(CACHE_KEY_PARAM, cacheKey);
	const str = query.toString();
	return str === '' ? '' : `?${str}`;
}

/**
 * 時刻を intervalMs 単位に切り捨てた値を返す。
 * 定期的に再取得する呼び出しのキャッシュキーにすると、cacheSec が長いエンドポイントでも
 * 少なくとも intervalMs ごとに新しい結果を取れる。同じ区間のリクエストは CDN で共有される。
 */
export function timeBucketCacheKey(intervalMs: number, now = Date.now()): string {
	return Math.floor(now / intervalMs).toString();
}
```

- [ ] **手順 5: テストが通ることを確かめる**

```bash
cd packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/misskey-api-get.test.ts
```

期待する結果: すべて PASS。

- [ ] **手順 6: `misskeyApiGet` を変える**

`packages/frontend/src/utility/misskey-api.ts` の import に足す。

```ts
import { buildGetQuery } from '@/utility/misskey-api-get.js';
import type { GetAllowedEndpoint, GetSafeParams } from '@/utility/misskey-api-get.js';
```

`misskeyApiGet` の型引数と引数を次のように変える。

```ts
export function misskeyApiGet<
	ResT = void,
	E extends GetAllowedEndpoint = GetAllowedEndpoint,
	P extends Misskey.Endpoints[E]['req'] & GetSafeParams = Misskey.Endpoints[E]['req'] & GetSafeParams,
	_ResT = ResT extends void ? Misskey.api.SwitchCaseResponseType<E, P> : ResT,
>(
	endpoint: E,
	data: P = {} as any,
	opts: { cacheKey?: string } = {},
): Promise<_ResT> {
```

本体の `const query = new URLSearchParams(data as any);` の行を消し、`window.fetch` の URL を次のように変える。

```ts
		window.fetch(`${apiUrl}/${endpoint}${buildGetQuery(data, opts.cacheKey)}`, {
```

- [ ] **手順 7: 型チェックで既存の呼び出しが通ることを確かめる**

```bash
cd packages/frontend && pnpm typecheck
```

期待する結果: エラーなし。`Misskey.Endpoints[E]['req'] & GetSafeParams` で既存の `misskeyApiGet` の呼び出しが型エラーになったら、`P` の制約の書き方を直す (呼び出し側を `as any` で逃がさない)。

- [ ] **手順 8: lint を実行してコミットする**

```bash
cd packages/frontend && npx eslint --quiet src/utility/misskey-api.ts src/utility/misskey-api-get.ts test/unit/misskey-api-get.test.ts
cd ../.. && node scripts/check-spdx.mjs
git add packages/frontend/src/utility/misskey-api.ts packages/frontend/src/utility/misskey-api-get.ts packages/frontend/test/unit/misskey-api-get.test.ts
git commit -m "feat(frontend): misskeyApiGet を GET 対応のエンドポイントに限り、null を送らず、キャッシュキーを付けられるように

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### タスク 3: 絵文字の一覧を GET とキャッシュキーで取る

**ファイル:**
- 変更: `packages/frontend/src/custom-emojis.ts` (import と `fetchCustomEmojis`)
- テスト: `packages/frontend/test/unit/custom-emojis-fetch.test.ts`

**インターフェース:**
- 使うもの: タスク 2 の `misskeyApiGet(endpoint, data, { cacheKey })`
- 後のタスクに渡すもの: なし

- [ ] **手順 1: 失敗するテストを書く**

`packages/frontend/test/unit/custom-emojis-fetch.test.ts` を作る。

```ts
/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@/utility/idb-proxy.js', () => ({
	get: vi.fn(async () => undefined),
	set: vi.fn(async () => {}),
}));

vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: vi.fn(),
	misskeyApiGet: vi.fn(),
}));

const { misskeyApi, misskeyApiGet } = await import('@/utility/misskey-api.js');
const { fetchCustomEmojis } = await import('@/custom-emojis.js');

describe('fetchCustomEmojis', () => {
	beforeEach(() => {
		vi.mocked(misskeyApi).mockReset();
		vi.mocked(misskeyApiGet).mockReset();
		vi.mocked(misskeyApiGet).mockResolvedValue({ emojis: [] });
		vi.mocked(misskeyApi).mockImplementation(async (endpoint: string) => {
			if (endpoint === 'emojis') return { emojis: [] };
			throw new Error(`unexpected endpoint: ${endpoint}`);
		});
	});

	test('emojis/stats の値をキャッシュキーにして GET で取る', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 3, lastUpdatedAt: '2026-11-01T00:00:00.000Z' });
		await fetchCustomEmojis();
		expect(misskeyApiGet).toHaveBeenCalledWith('emojis', {}, { cacheKey: '3-2026-11-01T00:00:00.000Z' });
		expect(misskeyApi).toHaveBeenCalledTimes(1); // emojis/stats だけ
	});

	test('絵文字が 1 つもなくても (lastUpdatedAt が null) 取れる', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 0, lastUpdatedAt: null });
		await fetchCustomEmojis();
		expect(misskeyApiGet).toHaveBeenCalledWith('emojis', {}, { cacheKey: '0-' });
	});

	test('強制再取得では POST で取る', async () => {
		vi.mocked(misskeyApi).mockResolvedValueOnce({ count: 3, lastUpdatedAt: '2026-11-01T00:00:00.000Z' });
		await fetchCustomEmojis(true);
		expect(misskeyApi).toHaveBeenCalledWith('emojis');
		expect(misskeyApiGet).not.toHaveBeenCalled();
	});
});
```

- [ ] **手順 2: テストが失敗することを確かめる**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn/packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/custom-emojis-fetch.test.ts
```

期待する結果: 1 件目と 2 件目が「`misskeyApiGet` が呼ばれていない」で失敗し、3 件目は通る。モジュールの読み込みで失敗したら、`custom-emojis.ts` が import しているほかのモジュールを `vi.mock` に足してから進める。

- [ ] **手順 3: 実装する**

`custom-emojis.ts` の import を変える。

```ts
import { misskeyApi, misskeyApiGet } from '@/utility/misskey-api.js';
```

`fetchCustomEmojis` の中の次の 2 行を

```ts
		// GETだとキャッシュで古いリストが返ってきうるのでPOST
		const res = await misskeyApi('emojis');
```

次のように置き換える。

```ts
		// stats が変われば URL も変わるので、CDN やブラウザのキャッシュから古い一覧が返ることはない
		// 強制再取得はキャッシュの不具合から抜け出すための経路なので、キャッシュを通らない POST で取る
		const res = force
			? await misskeyApi('emojis')
			: await misskeyApiGet('emojis', {}, { cacheKey: `${stats.count}-${stats.lastUpdatedAt ?? ''}` });
```

- [ ] **手順 4: テストが通ることを確かめる**

```bash
cd packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/custom-emojis-fetch.test.ts
```

期待する結果: 3 件とも PASS。

- [ ] **手順 5: lint・型チェックを実行してコミットする**

```bash
cd packages/frontend && npx eslint --quiet src/custom-emojis.ts test/unit/custom-emojis-fetch.test.ts && pnpm typecheck
cd ../.. && node scripts/check-spdx.mjs
git add packages/frontend/src/custom-emojis.ts packages/frontend/test/unit/custom-emojis-fetch.test.ts
git commit -m "feat(frontend): カスタム絵文字の一覧を、emojis/stats をキャッシュキーにした GET で取る

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### タスク 4: meta を GET で取る

**ファイル:**
- 変更: `packages/frontend/src/instance.ts` (import と `fetchInstance`)
- 変更: `packages/frontend/src/pages/welcome.vue` (`fetchInstance(true)` の呼び出し)
- テスト: `packages/frontend/test/unit/instance-fetch.test.ts`

**インターフェース:**
- 使うもの: タスク 2 の `misskeyApiGet`、タスク 1 の `meta` の GET 対応
- 後のタスクに渡すもの: `fetchInstance(force?: boolean, viaHttpCache?: boolean): Promise<Misskey.entities.MetaDetailed>`

- [ ] **手順 1: 失敗するテストを書く**

`packages/frontend/test/unit/instance-fetch.test.ts` を作る。

```ts
/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@/utility/misskey-api.js', () => ({
	misskeyApi: vi.fn(async () => ({ name: 'post' })),
	misskeyApiGet: vi.fn(async () => ({ name: 'get' })),
}));

const { misskeyApi, misskeyApiGet } = await import('@/utility/misskey-api.js');
const { fetchInstance } = await import('@/instance.js');

describe('fetchInstance', () => {
	beforeEach(() => {
		vi.mocked(misskeyApi).mockClear();
		vi.mocked(misskeyApiGet).mockClear();
	});

	test('通常の取得は GET で取る', async () => {
		await fetchInstance(true, true);
		expect(misskeyApiGet).toHaveBeenCalledWith('meta', { detail: true });
		expect(misskeyApi).not.toHaveBeenCalled();
	});

	test('強制再取得 (管理画面の保存後など) は POST で取る', async () => {
		await fetchInstance(true);
		expect(misskeyApi).toHaveBeenCalledWith('meta', { detail: true });
		expect(misskeyApiGet).not.toHaveBeenCalled();
	});
});
```

- [ ] **手順 2: テストが失敗することを確かめる**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn/packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/instance-fetch.test.ts
```

期待する結果: 1 件目が「`misskeyApiGet` が呼ばれていない」で失敗する。モジュールの読み込みで失敗したら、`instance.ts` が import している `@/local-storage.js` を `vi.mock` に足して (`miLocalStorage` の `getItem` は `null`、`setItem` は何もしない関数にする) から進める。

- [ ] **手順 3: 実装する**

`instance.ts` の import を変える。

```ts
import { misskeyApi, misskeyApiGet } from '@/utility/misskey-api.js';
```

`fetchInstance` を次のように変える。

```ts
/**
 * @param force localStorage のキャッシュが新しくても取り直す
 * @param viaHttpCache GET で取り、CDN とブラウザのキャッシュを使う。
 *   管理画面で保存した直後など、最新の値が必要なときは false にして POST で取る
 */
export async function fetchInstance(force = false, viaHttpCache = !force): Promise<Misskey.entities.MetaDetailed> {
	if (!force) {
		const cachedAt = miLocalStorage.getItem('instanceCachedAt') ? parseInt(miLocalStorage.getItem('instanceCachedAt')!) : 0;

		if (Date.now() - cachedAt < 1000 * 60 * 60) {
			return instance;
		}
	}

	const meta = viaHttpCache
		? await misskeyApiGet('meta', { detail: true })
		: await misskeyApi('meta', { detail: true });
```

(以降の `for (const [k, v] of Object.entries(meta))` からは変えない。)

`welcome.vue` の

```ts
fetchInstance(true).then((res) => {
```

を次のように変える。

```ts
// 未ログインの訪問者が開くたびに呼ぶので、CDN のキャッシュを使う
fetchInstance(true, true).then((res) => {
```

- [ ] **手順 4: テストが通ることを確かめる**

```bash
cd packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/instance-fetch.test.ts
```

期待する結果: 2 件とも PASS。

- [ ] **手順 5: セットアップ直後の流れを確かめる**

`packages/frontend/src/pages/welcome.setup.vue` を読み、管理者を作ったあとに `login(token)` で再読み込みすることを確かめる。再読み込み後はログイン状態なので welcome ページを通らず、`requireSetup: true` の古い meta を使う経路がないことを確かめる。別の経路で welcome ページに戻るなら、その経路では `fetchInstance(true)` (POST) を使うように直す。

- [ ] **手順 6: lint・型チェックを実行してコミットする**

```bash
cd packages/frontend && npx eslint --quiet src/instance.ts src/pages/welcome.vue test/unit/instance-fetch.test.ts && pnpm typecheck
cd ../.. && node scripts/check-spdx.mjs
git add packages/frontend/src/instance.ts packages/frontend/src/pages/welcome.vue packages/frontend/test/unit/instance-fetch.test.ts
git commit -m "feat(frontend): サーバーの情報 (meta) を GET で取り、管理画面の再取得だけ POST に残す

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### タスク 5: stats・federation/instances・retention・hashtags/list の呼び出しを GET にする

**ファイル:**
- 変更: `packages/frontend/src/components/MkVisitorDashboard.vue` (74 行目付近)
- 変更: `packages/frontend/src/pages/about.overview.vue` (142 行目付近)
- 変更: `packages/frontend/src/ui/_common_/statusbar-federation.vue` (55 行目付近)
- 変更: `packages/frontend/src/widgets/WidgetInstanceCloud.vue` (63 行目付近)
- 変更: `packages/frontend/src/widgets/WidgetFederation.vue` (67 行目付近)
- 変更: `packages/frontend/src/components/MkRetentionLineChart.vue` (51 行目付近)
- 変更: `packages/frontend/src/components/MkRetentionHeatmap.vue` (46 行目付近)
- 変更: `packages/frontend/src/pages/explore.users.vue` (160・167 行目付近)

**インターフェース:**
- 使うもの: タスク 2 の `misskeyApiGet` と `timeBucketCacheKey`、タスク 1 の `stats` / `hashtags/list` の GET 対応
- 後のタスクに渡すもの: なし

このタスクは呼び出しの置き換えだけで、新しいロジックはない。確認は型チェック・lint・タスク 6 の開発サーバーで行う。

- [ ] **手順 1: stats**

`MkVisitorDashboard.vue` と `about.overview.vue` で、`misskeyApi('stats', {})` を `misskeyApiGet('stats')` に替える。import は `import { misskeyApiGet } from '@/utility/misskey-api.js';` にする (`misskeyApi` をほかで使っていれば両方を import する)。

- [ ] **手順 2: retention**

`MkRetentionLineChart.vue` と `MkRetentionHeatmap.vue` で、`misskeyApi('retention', { })` を `misskeyApiGet('retention')` に替え、import を同じように直す。

- [ ] **手順 3: hashtags/list**

`explore.users.vue` の 2 か所で、`misskeyApi('hashtags/list', {` を `misskeyApiGet('hashtags/list', {` に替え、import を直す。

- [ ] **手順 4: federation/instances (定期的に再取得する 3 か所)**

3 ファイルとも、import に `import { timeBucketCacheKey } from '@/utility/misskey-api-get.js';` を足し、`misskeyApiGet` を import する。

`statusbar-federation.vue`:

```ts
const tick = () => {
	// cacheSec が 1 時間なので、1 分ごとにキャッシュキーを変えて新しい結果を取る
	misskeyApiGet('federation/instances', {
		sort: '+latestRequestReceivedAt',
		limit: 30,
	}, { cacheKey: timeBucketCacheKey(60 * 1000) }).then(res => {
```

`WidgetInstanceCloud.vue`:

```ts
useInterval(() => {
	// cacheSec が 1 時間なので、1 分ごとにキャッシュキーを変えて新しい結果を取る
	misskeyApiGet('federation/instances', {
		sort: '+latestRequestReceivedAt',
		limit: 25,
	}, { cacheKey: timeBucketCacheKey(60 * 1000) }).then(res => {
```

`WidgetFederation.vue`:

```ts
async function fetchInstances() {
	// cacheSec が 1 時間なので、1 分ごとにキャッシュキーを変えて新しい結果を取る
	const fetchedInstances = await misskeyApiGet('federation/instances', {
		sort: '+latestRequestReceivedAt',
		limit: 5,
	}, { cacheKey: timeBucketCacheKey(60 * 1000) });
```

- [ ] **手順 5: 置き換え漏れと、POST のまま残すべき呼び出しを確かめる**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn/packages/frontend/src
grep -rnE "misskeyApi\('(stats|retention|hashtags/list|federation/instances|meta|emojis)'" . 
```

期待する結果: 次の呼び出しだけが残っている。

- `pages/admin/overview.stats.vue` の `stats`
- `pages/admin/overview.vue` と `pages/admin/overview.instances.vue` の `federation/instances`
- `instance.ts` の `meta` (POST の経路)、`pages/_error_.vue` の `meta`
- `custom-emojis.ts` の `emojis` (強制再取得の経路)

- [ ] **手順 6: lint・型チェックを実行してコミットする**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn/packages/frontend
npx eslint --quiet src/components/MkVisitorDashboard.vue src/pages/about.overview.vue src/ui/_common_/statusbar-federation.vue src/widgets/WidgetInstanceCloud.vue src/widgets/WidgetFederation.vue src/components/MkRetentionLineChart.vue src/components/MkRetentionHeatmap.vue src/pages/explore.users.vue
pnpm typecheck
cd ../.. && git add packages/frontend/src
git commit -m "feat(frontend): 統計・連合・継続率・ハッシュタグの取得を GET にして CDN のキャッシュに載せる

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### タスク 6: 動作確認・統合の事前確認・統合スクリプトへの登録

**ファイル:**
- 変更: `/Users/riin/workspace/misskey-worktrees/mistems-main/main-統合.sh` (`squash-prep` スキルで足す)
- 移動: `docs/planning/2026-12-01-APIのGET対応とCDNキャッシュ.md` と本手順書を `docs/` の直下へ

- [ ] **手順 1: フロントのテストをまとめて実行する**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn/packages/frontend && npx vitest run --globals --config vitest.config.unit.ts test/unit/misskey-api-get.test.ts test/unit/custom-emojis-fetch.test.ts test/unit/instance-fetch.test.ts
```

期待する結果: すべて PASS。

- [ ] **手順 2: autogen に差分がないことを改めて確かめる**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn && pnpm build-misskey-js-with-types && git status --short packages/misskey-js
```

期待する結果: 何も表示されない。

- [ ] **手順 3: mistems-main に当ててコンフリクトしないことを確かめる**

統合スクリプトの最後に置いたときと同じ状況を、`mistems-main` の HEAD から作った一時 worktree で再現する。`squash_merge --base` と同じく、`git diff --binary <base> <branch> | git apply --3way --index` で当てる。`mistems-main` の作業ツリーは変えない。

```bash
cd /Users/riin/workspace/misskey-worktrees/mistems-main
git worktree add --detach <scratchpad>/trial-apply HEAD
cd <scratchpad>/trial-apply
git diff --binary refs/heads/perf/emojis-cache refs/heads/feat/api-get-cdn | git apply --3way --index; echo "apply=$?"
git ls-files -u
cd /Users/riin/workspace/misskey-worktrees/mistems-main && git worktree remove --force <scratchpad>/trial-apply
```

期待する結果: `apply=0` で、`git ls-files -u` が何も表示しない。コンフリクトが出たら、どのブランチとぶつかったかを `main-統合.sh` から調べ、ユーザーに報告して方針を決める (勝手に解消しない)。

- [ ] **手順 4: 開発サーバーで確かめる**

`orb-dev-server` スキルで、この worktree の開発サーバーを起動する。Playwright MCP で次を確かめ、Network の一覧のスクリーンショットを撮る (見た目は変わらないので、画面のスクリーンショットは要らない)。

1. ログインせずにトップ (welcome) を開くと、`GET /api/meta?detail=true` が送られ、応答に `Cache-Control: public, max-age=60` が付く
2. 「サーバーについて」を開くと `GET /api/stats` が送られる
3. ログインして起動すると、`POST /api/emojis/stats` のあとに `GET /api/emojis?_v=<count>-<lastUpdatedAt>` が送られる。2 回目の起動では、stats が同じなので `emojis` を取らない
4. 管理者でカスタム絵文字を 1 つ追加して再読み込みすると、`_v` の値が変わる
5. ステータスバーに連合の表示を出すと、`GET /api/federation/instances?sort=...&limit=30&_v=<数字>` が送られ、1 分たつと `_v` が変わる
6. 管理画面で設定を保存すると、`POST /api/meta` が送られる

- [ ] **手順 5: shipping-misskey-change スキルのチェックを通す**

- [ ] **手順 6: riin に push する**

riin と systems の `develop` を `origin/develop` にそろえてから (どちらも fast-forward だけで済むことを確かめる)、push する。

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn
git fetch riin develop && git fetch systems develop
git merge-base --is-ancestor riin/develop origin/develop && git merge-base --is-ancestor systems/develop origin/develop
git push riin origin/develop:refs/heads/develop
git push systems origin/develop:refs/heads/develop
git push -u riin feat/api-get-cdn
```

- [ ] **手順 7: 統合スクリプトに登録する**

`squash-prep` スキルで `main-統合.sh` にエントリを足す。ただし次の点はスキルの既定と違うので、手で合わせる。

- エントリは `squash_merge riin/feat/api-get-cdn --base riin/perf/emojis-cache` にする
- エントリは**スクリプトの最後** (最後の `squash_merge` + `git commit` の組のあと) に置く
- エントリの上に、次のコメントを書く

```fish
# API の GET 対応と CDN キャッシュ (meta・stats・emojis などを Web から GET で呼ぶ)
# perf/emojis-cache の上に積んだブランチ (絵文字の取得処理が emojis-cache のものなので)。emojis-cache を作り直したら、このブランチも載せ直す
# ほかのブランチの差分がこの変更の上に当たらないよう、最後に置く
```

- 台帳には「統合済み」で 1 行足す。CHANGELOG の自由帳には「よく使う API を GET で呼び、CDN にキャッシュさせてサーバーの負荷を下げるように」と 1 行足す

- [ ] **手順 8: 計画書を `docs/` の直下へ移してコミットする**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn
git mv "docs/planning/2026-12-01-APIのGET対応とCDNキャッシュ.md" docs/
git mv "docs/planning/2026-12-01-APIのGET対応とCDNキャッシュ-実装手順.md" docs/
git commit -m "docs: API の GET 対応と CDN キャッシュの計画書を完了済みに移す

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push riin feat/api-get-cdn
```

- [ ] **手順 9: 後片付け**

```bash
cd /Users/riin/workspace/misskey-worktrees/feat/api-get-cdn
docker compose -p api-get-cdn-test -f packages/backend/test/compose.yml down
```

開発サーバーは `orb-dev-server` スキルの手順で止める。`main-統合.sh` を変えたので、`mistems-readme` スキルを続けて実行するかユーザーに確かめる。
