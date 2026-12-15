# API の GET 対応と CDN キャッシュ

## 目的

Misskey の API はほぼすべて POST で呼ばれるので、CDN がキャッシュできません。閲覧者によって結果が変わらないエンドポイントを GET でも受け付けるようにし、Web クライアントからの呼び出しを GET に替えます。目的は、CDN に応答をキャッシュさせてオリジン (Misskey 本体と DB) の負荷を下げることです。とくに、起動のたびに全員が呼ぶ `emojis` と `meta` の効果が大きいと見込んでいます。

## 前提

上流には次の仕組みがすでにあり、これを使います。

- エンドポイントの `meta.allowGet: true` で GET も受け付ける。POST はそのまま使える
- `meta.cacheSec` を書くと、トークンなしの GET にだけ `Cache-Control: public, max-age=<cacheSec>` を付ける (`ApiCallService.handleRequest`)
- GET のクエリは文字列で届くので、paramDef が `boolean` / `number` / `integer` の値だけを `JSON.parse` で戻す (`ApiCallService` の「Cast non JSON input」)
- フロントの `misskeyApiGet` はトークンを送らずに GET する。そのため、ログイン中のユーザーのリクエストも CDN のキャッシュに当たる

CDN 側の設定 (Cloudflare なら `/api/*` を対象にする Cache Rule など) は、このブランチの範囲外とします。CDN は `Cache-Control: public` に従うものとします。

## 範囲

閲覧者によって結果が変わらないエンドポイントだけを扱います。`isFollowing` などを `me` で計算するエンドポイント (`pinned-users`、`*/featured`、`notes/show`、`users/show` など) は扱いません。

管理画面からの呼び出しと、編集した直後に最新の値が必要な呼び出しは POST のまま残します。`federation/instances` はモデレーター向けの項目を `me` で付けるので、管理画面では POST が必要です。

| エンドポイント | バックエンド | Web から GET にする呼び出し | POST のまま残す呼び出し |
| --- | --- | --- | --- |
| `emojis` | 変更しない (`cacheSec: 3600`) | 絵文字の一覧の取得 (`custom-emojis.ts`)。起動時の初回取得 (`fetchCustomEmojis(true, true)`) も含む。`emojis/stats` の値をキャッシュキーにする | `clear-cache.ts` の `fetchCustomEmojis(true)` |
| `emojis/stats` | 変更しない | なし | 起動時の確認 (最新かどうかを確かめる問い合わせなので、キャッシュさせない) |
| `meta` | `allowGet: true`、`cacheSec: 60` を足す | `fetchInstance()` の通常の取得、welcome ページ | 管理画面と `clear-cache.ts` の `fetchInstance(true)`、`_error_.vue` |
| `stats` | `allowGet: true`、`cacheSec: 60 * 10` を足す | `MkVisitorDashboard.vue`、`about.overview.vue` | `admin/overview.stats.vue` |
| `federation/instances` | 変更しない (`cacheSec: 3600`) | `statusbar-federation.vue`、`WidgetInstanceCloud.vue`、`WidgetFederation.vue`。1 分単位に丸めた時刻をキャッシュキーにする | `admin/overview.vue`、`admin/overview.instances.vue` |
| `retention` | 変更しない | `MkRetentionLineChart.vue`、`MkRetentionHeatmap.vue` | なし |
| `hashtags/list` | `allowGet: true`、`cacheSec: 60 * 5` を足す | `explore.users.vue` | なし |
| `charts/*` (`active-users`、`notes`、`ap-request`、`user/notes`、`user/following`、`user/pv`) | 変更しない (`cacheSec: 3600`) | `MkVisitorDashboard.ActiveUsersChart.vue`、`MkHeatmap.vue`、`pages/user/activity.*.vue` | 管理画面 (`admin/overview.ap-requests.vue`、`admin/overview.active-users.vue`) |

`announcements/groups` は MISTEMS 独自のエンドポイント (feat/announcement-groups) で develop にないので、対象から外します。

embed (`packages/frontend-embed`) は、meta を HTML に埋め込んで受け取ります。API で取るのは開発モードのときだけなので、対象から外します。

## 設計

### misskey-js との関係

misskey-js と paramDef には手を入れません。

- misskey-js の生成器は OpenAPI の `post` しか読まないので、`allowGet` を足しても `autogen/` に差分は出ない
- paramDef にキャッシュキー用のパラメータを足すと autogen に差分が出て、統合のたびにぶつかりやすくなる。そのため、キャッシュキーは paramDef にないクエリ `_v` にする

型の食い違いは、フロントの `misskeyApiGet` で吸収します。

### フロント

新しいファイル `packages/frontend/src/utility/misskey-api-get.ts` に、次のものを置きます。

- `GetAllowedEndpoint`: バックエンドで `allowGet: true` のエンドポイント名の union
- `GetSafeParams`: 値が `string` / `number` / `boolean` / `null` / `undefined` だけのオブジェクト型。配列やオブジェクトは GET のクエリで戻せないので、型で拒否する
- `buildGetQuery(data, cacheKey?)`: `null` と `undefined` のキーを落とし、残りを文字列にして `URLSearchParams` を作る。`cacheKey` があれば最後に `_v` を付ける。`null` を送ると文字列の `"null"` として届き、`host: null` が「ホスト名が null の文字列」での絞り込みになってしまうためである
- `timeBucketCacheKey(intervalMs, now?)`: 時刻を `intervalMs` 単位に切り捨てた値を文字列で返す。数秒〜数分ごとに再取得する呼び出しが、`cacheSec` の長いエンドポイントから古い値を受け取り続けないようにするためである。同じ区間に来たリクエストは、ほかの利用者とも CDN のキャッシュを共有できる

`packages/frontend/src/utility/misskey-api.ts` の `misskeyApiGet` は、次のように変えます。上流のファイルなので、変更は数行に収めます。

- 型引数 `E` を `GetAllowedEndpoint` に限る
- `data` の型に `GetSafeParams` を重ねる
- 3 番目の引数 `opts?: { cacheKey?: string }` を足す
- クエリの組み立てを `buildGetQuery` に替える

`GET /api/<endpoint>?` のように、クエリが空のときに `?` だけが残る書き方は避けます。CDN のキャッシュキーを 1 つにそろえるためです。

### バックエンド

`meta.ts`、`stats.ts`、`hashtags/list.ts` の `meta` に `allowGet` と `cacheSec` を足します。

`_v` は取り除かずにエンドポイントへ渡します。Ajv は paramDef にないプロパティを拒否せず (`additionalProperties: false` のエンドポイントは 0 件)、`_v` を使うエンドポイントもありません。上流のファイル (`ApiCallService.ts`) を変えないほうが、上流を取り込むときにぶつかる箇所が減るためです。

### 絵文字

`custom-emojis.ts` の `fetchCustomEmojis` で、`emojis/stats` の結果から `${count}-${lastUpdatedAt}` を作り、`misskeyApiGet('emojis', {}, { cacheKey })` で一覧を取ります。`lastUpdatedAt` が `null` (絵文字が 1 つもない) のときは空の文字列にします。

絵文字が追加・更新・削除されると `count` か `lastUpdatedAt` が変わり、キャッシュキーも変わります。そのため、CDN やブラウザのキャッシュから古い一覧が返ることはありません。今ある「GET だとキャッシュで古いリストが返ってきうるので POST」というコメントは消します。

`fetchCustomEmojis` には、`fetchInstance` と同じく `viaHttpCache` (既定は `!force`) を足します。起動時に手元のキャッシュがないときの取得 (`boot/common.ts`) は、stats が同じでも取り直す (`force`) 一方で、初めての訪問者が多いので GET で取ります (`fetchCustomEmojis(true, true)`)。`clear-cache.ts` の `fetchCustomEmojis(true)` は、今までどおり POST で取ります。キャッシュの不具合から抜け出すための経路を残しておくためです。

### 定期的に再取得する呼び出し

`statusbar-federation.vue` (5 秒以上の設定値ごと)、`WidgetInstanceCloud.vue` (3 分ごと)、`WidgetFederation.vue` (1 分ごと) は、`federation/instances` を定期的に取り直します。このエンドポイントは `cacheSec: 3600` なので、そのまま GET にすると最長 1 時間同じ結果が返ります。そこで、`timeBucketCacheKey(60 * 1000)` をキャッシュキーにして、少なくとも 1 分ごとに新しい結果を取るようにします。ステータスバーの更新間隔を 1 分より短くしていても、内容が変わるのは 1 分ごとになります。

### meta

`fetchInstance(force = false, viaHttpCache = !force)` とします。

- `viaHttpCache` が真なら `misskeyApiGet('meta', { detail: true })`、偽なら今までどおり POST で取る
- welcome ページは、localStorage のキャッシュを無視するために `fetchInstance(true)` を呼んでいる。これを `fetchInstance(true, true)` にする。未ログインの訪問者が多いと、このページが `emojis` に次いでオリジンを叩く
- 管理画面と `clear-cache.ts` の `fetchInstance(true)` は POST のまま残る。保存した直後の値や、キャッシュを消した直後の値が必要なためである
- `requireSetup` は、セットアップが終わればログイン状態で再読み込みするので、welcome ページで古い値を使うことはない。実装のときに `XSetup` の流れを確かめる

## ブランチと統合

- ブランチ `feat/api-get-cdn` は `riin/perf/emojis-cache` の上に積む。絵文字の取得処理 (stats で確かめてから取る) は emojis-cache が入れたもので、develop にはないためである
- `main-統合.sh` では `squash_merge riin/feat/api-get-cdn --base riin/perf/emojis-cache` を使い、**スクリプトの最後に置く**。ほかのブランチの差分がこのブランチの変更の上に当たらなくなる。また、`mistems-main` の HEAD に差分を当てるだけで、統合と同じ結果を事前に確かめられる
- emojis-cache を作り直したら、このブランチも載せ直す。台帳のコメントにもそう書く

### 統合で重なるブランチ

`main-統合.sh` の 54 ブランチと、触るファイルの重なりを調べた結果を示す。

| ブランチ | 重なるファイル | 見込み |
| --- | --- | --- |
| emojiDetailDialog | `custom-emojis.ts` | ファイル先頭への追加で、`fetchCustomEmojis` から離れている |
| feat/emoji-search-more-and-and | `custom-emojis.ts` | emojis-cache との衝突は統合時に解消済みで、今回変える行はその後の内容に含まれる |
| release/FavstarTimemachineGapMarker | `instance.ts` | 型定義の hunk で、`fetchInstance` の本体から約 10 行離れている |
| perf/emojis-cache | `custom-emojis.ts`、`emojis.ts` | この上に積むので、ぶつからない |
| perf/stats-reaction-count-estimate | `stats.ts` | import と constructor の hunk で、`meta` からは離れている |

どの見込みも、実装後に `mistems-main` へ差分を当てて確かめる。

## テスト

- フロント (vitest)
  - `buildGetQuery`: `null` と `undefined` を落とすこと、真偽値と数値を文字列にすること、`_v` を最後に付けること、空なら空の文字列を返すこと
  - `timeBucketCacheKey`: 同じ区間の時刻は同じ値、次の区間は別の値になること
  - `fetchCustomEmojis`: stats から作ったキャッシュキーで GET すること、`force` なら POST すること
  - `fetchInstance`: `viaHttpCache` に応じて GET と POST を使い分けること
  - `GetAllowedEndpoint` の一覧と、バックエンドの `allowGet: true` のエンドポイントが一致すること。テストからバックエンドのエンドポイントのソースを読んで比べる。ほかのブランチが `allowGet` を足したときに、統合後のテストで気づけるようにするためである
- バックエンド (e2e)
  - `GET /api/meta?detail=true&_v=x` が 200 を返し、`Cache-Control: public, max-age=60` が付くこと (paramDef にない `_v` があっても弾かれないこと)
  - 同じ GET にトークンを付けると `Cache-Control` が `private` になること
  - `GET /api/stats` と `GET /api/hashtags/list?sort=...` が 200 を返すこと
- 統合の事前確認
  - `git diff riin/perf/emojis-cache feat/api-get-cdn | git apply --3way --check` を `mistems-main` の HEAD に対して実行し、コンフリクトしないこと
  - `pnpm build-misskey-js-with-types` を実行し、`packages/misskey-js/src/autogen/` に差分が出ないこと
- 開発サーバー (orb-dev-server)
  - Network の一覧で、対象の呼び出しが GET になっていること、レスポンスヘッダーが `public` であることを確かめる
  - 絵文字を追加したあと、`_v` が変わって新しい一覧が取れることを確かめる

## 完了の条件

- 上の表の呼び出しが GET になり、POST のまま残すものは変わっていない
- テストがすべて通り、autogen に差分がない
- `mistems-main` に差分を当ててコンフリクトしない
- `main-統合.sh` に squash merge のエントリと台帳の行がある
