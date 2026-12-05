# デプロイ（DEPLOYMENT）

本番はCloudflare Workersで配信しています。Cloudflare Pagesや別アカウントのWorkerへはデプロイしません。

| 対象                   | Worker          | URL                                               | D1                |
| ---------------------- | --------------- | ------------------------------------------------- | ----------------- |
| 公開サイト・学習サイト | `atlasez01`     | `https://atlasez.org` / `https://www.atlasez.org` | `atlasez-reports` |
| 運営用サイト           | `atlasez-admin` | `https://admin.atlasez.org`                       | `atlasez-reports` |

## 正規の手順

1. `main`へマージする前にCIを通す
2. ローカルで `npm run verify:deploy-config` を実行する
3. 公開サイトは`Atlasez/Atlasez01`の`main`を対象にしたCloudflare Workers Buildsだけで反映する。記事版マニフェストを作成し、Cloudflare候補Versionの内容をD1へ記録してから100%配信へ切り替える。詳細は公開repositoryの[デプロイ手順](https://github.com/Atlasez/Atlasez01/blob/main/docs/DEPLOYMENT.md)を参照する。Workers Buildsが候補登録まで含む経路として動作しない場合は公開を止め、手動deployで迂回しない。
4. ADMINはPRのCI成功と通常のPR手順での確認後、`main`をProduction branchに固定したCloudflare Workers Buildsだけで反映する。`.github/workflows/deploy-admin-from-github.yml`は検証専用で配信しない。対象mainのBuild/Version/SHAと認証済みChromeの証拠を揃えて配信完了を記録する。`npm run deploy:admin`は別途明示承認された緊急例外だけに限り、詳細は[`ADMIN_DEPLOYMENT_POLICY.md`](ADMIN_DEPLOYMENT_POLICY.md)を参照する。
5. 配信成功を証拠で確認した後、Chromeで公開サイト、`/admin/portal/`、`/admin/member-calendar/`、`/admin/manage/?project=atlas`を確認する

ADMINのmain protectionではCI status checkを維持し、レビュー承認の必須数は0のままとする。通常のPR変更手順でレビューを確認することは、branch protectionで承認を必須化することを意味しない。

本番Worker名・アカウント・ルート・D1は設定ファイルに固定し、`npm run verify:deploy-config`で確認します。ADMINのローカル緊急deployは、これに加えてmain由来の承認SHAとbuild-infoを検証します。

## ビルド設定

公開サイト本番ビルドでは次を固定します。

```bash
SITE_URL=https://atlasez.org
BASE_PATH=/
```

ADMINのproduction buildは次を固定します。

```bash
ATLASEZ_BUILD_TARGET=admin SITE_URL=https://admin.atlasez.org BASE_PATH=/
```

Workers Buildsは固定repository `Atlasez/Admin-Atlasez` / Production branch `main` / Worker `atlasez-admin`を使います。PRのCI成功・レビューに加えて、Build側でも全検証を成功条件にします。

```bash
# Workers Builds: Build command
npm ci && npm ci --prefix prototypes/xai && npm run verify:deploy-config && npm run check && npm run lint && npm test && npm run format:check && ATLASEZ_BUILD_TARGET=admin SITE_URL=https://admin.atlasez.org BASE_PATH=/ CF_BRANCH=main npm run build && npm run verify:build-info && npx wrangler deploy --dry-run --config wrangler.admin.jsonc --keep-vars

# Workers Builds: Deploy command
npx wrangler deploy --config wrangler.admin.jsonc --keep-vars
```

ADMIN本番のWorkers Builds watch pathsとしてIncludes `*`、Excludes `docs/deployments/cloudflare-latest.json`を設定します。Dashboardで値を確認するまでは反映済みと扱いません。同期workflowは開いている監査PRが1件なら最新mainへ追従し、複数PRや監査JSON以外の差分・競合を検知したら停止します。監査PRがBuildを再起動して記録を古くする循環を避けます。設定の適用・復旧・検証は[`ADMIN_CLOUDFLARE_BUILD_WATCH_PATHS.md`](ADMIN_CLOUDFLARE_BUILD_WATCH_PATHS.md)に従ってください。共同編集WorkerはADMIN本体と別Buildであり、設定案は[`ADMIN_COLLABORATION_WORKER_BUILDS.md`](ADMIN_COLLABORATION_WORKER_BUILDS.md)にあります。

Build checkout SHA・接続branch・build-infoを照合し、既存bindings・varsを維持します。任意のSHAを環境変数へ固定して成果物の身元を偽装しません。切替時は検証専用Workflowをmainへ先に反映し、旧Actions deployの待機・実行中runを別途停止・記録してからWorkers Buildsを接続します。二経路の同時有効化は禁止します。接続手順は[`ADMIN_WORKERS_BUILDS_RECONCILIATION.md`](ADMIN_WORKERS_BUILDS_RECONCILIATION.md)を参照してください。この文書変更だけではCloudflare接続や本番反映は完了しません。

WorkerのGitHub同期はCronを分離して8件ずつ処理し、0130のD1チェックポイントから再開します。

D1 migrationは通常Build/Deployに含めません。2026-10-12に固定Accountと本番D1に対して最新mainの全migration一覧を読み取り専用で照合し、`No migrations to apply!` を確認しました。したがって、0127・0128・0129・0130はこの時点で未適用項目ではありません。これはmigration追跡状態の確認であり、全データの整合性検査ではありません。次のDB変更前には対象mainのmigration一覧、事前バックアップ、共有D1/旧Workerへの影響、復旧方法、隔離検証、明示した適用手順を再確認します。

配信後はWorkers Builds run・checkout SHA、固定Worker Version・100%配信、公開build-info、認証済みChromeを確認します。読み取り専用の`verify-admin-production.yml`はschedule/dispatchで最大15回、60秒間隔、job20分以内に照合し、未一致を失敗として報告します。監査JSONだけのmain advanceは公開SHAがmainの祖先で、差分が`docs/deployments/cloudflare-latest.json`だけと検証できる場合だけ許容します。

Workers Builds未接続・内部エラー・CI失敗・SHA不一致なら配信を止めてPR/Issueへ記録します。`npm run deploy:admin`はcleanなmain・remote main由来・明示承認SHA一致を検証し、緊急例外として対象SHAへの実行が別途明示承認された場合だけ使います。

`main`以外のプレビューは検索インデックスに入らないよう`noindex`になります。公開前に本番URLへ向けてビルドし直してください。

## 2026-11-30の本番照合記録

[Issue #509](https://github.com/Atlasez/Admin-Atlasez/issues/509) の配信障害は2026-11-04に解決。当日のBuild・Version・100%配信・Chromeの証跡はIssueにあります。

2026-11-30の最初の照合では、main `d74dbb76bd620c55a97dc1776e8b8636215f61fd`（[#649](https://github.com/Atlasez/Admin-Atlasez/pull/649)）の[main CI](https://github.com/Atlasez/Admin-Atlasez/actions/runs/46309140889) と [ADMINビルド検証](https://github.com/Atlasez/Admin-Atlasez/actions/runs/46309842311) は成功し、[Workers Builds](https://dash.cloudflare.com/812021e62fa20465950b61be55dfe064/workers/services/view/atlasez-admin/production/builds/1b161632-5377-4b52-9524-134229b8e383) は失敗しました。失敗したBuildのテストログは取得できず原因未特定でした。その後、[#659](https://github.com/Atlasez/Admin-Atlasez/pull/659) でmigration drillの時間依存テスト2件に30秒のtimeoutを設定し、テスト期待値や本番処理は変更せず解消しました。

最初の照合時点では公開build-infoが `bfded1f4d2c5635cea124d2fb68ed2196772c3cd` のままでした。これは#649に監査JSON以外の差分があったため旧版成功扱いにせず停止した記録です。[読み取り専用の配信監査記録](https://github.com/Atlasez/Admin-Atlasez/blob/76607520fa3b1961f3a5c703effa342cddf59049/docs/deployments/cloudflare-latest.json)では、その時点で#655のVersion `cb2d9a1a-474e-42a5-b02e-23b73a4510b7` が100%でした。

同日、[#659](https://github.com/Atlasez/Admin-Atlasez/pull/659) のmain SHA `34e5530d0432be87c0cbdd43b4f860161749e15a` は [PR CI](https://github.com/Atlasez/Admin-Atlasez/actions/runs/46384528788) と [main CI](https://github.com/Atlasez/Admin-Atlasez/actions/runs/46385538580) に成功しました。Cloudflare Workers Build `55a7168f-ce6d-4322-b67b-82e391994c43` は `main` と同じSHAをcheckoutし、Build/Deploy成功を確認しました。固定Worker `atlasez-admin` のProduction Version `f19d8542-0d77-46a0-b6f6-3922c366734d` は100%配信です。公開 [`build-info.json`](https://admin.atlasez.org/build-info.json) もrepository `Atlasez/Admin-Atlasez`、commit `34e5530d0432be87c0cbdd43b4f860161749e15a`、ref `main`、target `admin` で一致しました。

未認証GETではポータル、タスク、カレンダー、プロフィール、管理、記事の各画面がGoogleログインへ302で移動することを確認しました。これは認証境界の確認であり、ログイン後の画面動作確認ではありません。認証済みChromeによる主要ADMIN画面の確認は未完了です。この回復確認ではD1 migration、本番データ書込、手動deploy、Worker設定変更を行っていません。

## デプロイ後の最低確認

```bash
curl -fsS https://atlasez.org/robots.txt
curl -fsS https://atlasez.org/sitemap-0.xml
```

さらにChromeのログイン済みセッションで、管理トップに権限管理・運営メンバー管理・ジャンル・役割管理・応募管理・閲覧統計が表示されることを確認します。

## ロールバック

コードの復旧はmain由来SHA・固定Worker Version・D1互換性・影響・復旧方法をレビューしてから実施します。SHA不一致や古い画面を理由に、対象未確認のrollback/promote/cache purge/Route変更を行いません。追加済みD1データを安易に削除しません。
