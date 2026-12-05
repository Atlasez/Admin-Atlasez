# ADMIN共同編集WorkerのWorkers Builds

`atlasez-editorial-collaboration` は `atlasez-admin` から Durable Object binding で参照される別Workerです。ADMIN用Workers BuildはこのWorkerを配信しません。`npm run dry-run:admin:collaboration` は構成・bundle確認のみで、Cloudflareへ配信しません。

## Cloudflare設定案

Cloudflareの設定権限が使えるようになった後、設定を保存する前にこの値をPRでレビューします。

| 項目              | 値                                                                                |
| ----------------- | --------------------------------------------------------------------------------- |
| GitHub repository | `Atlasez/Admin-Atlasez`                                                           |
| Production branch | `main`                                                                            |
| Root directory    | repository root                                                                   |
| Account           | `812021e62fa20465950b61be55dfe064`                                                |
| Worker            | `atlasez-editorial-collaboration`                                                 |
| Build command     | `npm ci && npm run verify:deploy-config && npm run dry-run:admin:collaboration`   |
| Deploy command    | `npx wrangler deploy --config wrangler.editorial-collaboration.jsonc --keep-vars` |
| Development URLs  | `workers_dev` と `preview_urls` は無効                                            |
| Routes            | 追加しない。ADMIN Workerのbinding先としてだけ使う                                 |

Cloudflare側で既存のProduction variables/secretsを維持し、Preview branchの自動配信を無効にします。Watch pathsを設定する場合は、Worker entrypoint、import先、Wrangler config、lockfile、build scriptをすべて含めます。監査専用の `docs/deployments/cloudflare-latest.json` は除外します。依存関係が不明なファイルを除外しません。

このBuildはCI検証後の `main` から対象Workerだけを配信する正規経路です。Dashboard Editor、`wrangler versions upload`、ローカルからの直接deployを代替経路にしません。Workers Buildsの保存と初回BuildはCloudflareの外部設定変更なので、事前にPRで設定値・影響・復旧方法をレビューし、変更可能な担当者が適用します。

## 初回接続後の受入

1. Workers Buildsが `Atlasez/Admin-Atlasez` の `main` をcheckoutし、上記Build commandを実行した記録を確認する。
2. Buildが `atlasez-editorial-collaboration` 以外のWorkerへ配信していないこと、Workers.dev/Preview URLや新しいRouteが有効になっていないことを確認する。
3. Cloudflare VersionのWorker名、Build SHA、作成時刻、100%配信を記録する。ADMIN本体が参照するbinding名とscript名も確認する。
4. `src/editorial-collaboration-worker.ts` が要求するDurable Object class/storageと既存SQLite-backed Objectの互換性を確認する。必要なmigrationがある場合は、バックアップ・レビュー・明示した適用方法を配信前に別PRで扱う。
5. 認証済みChromeで記事編集・共同編集・revision保存・再読込を確認し、D1正本との再同期とWorker障害時の表示を検証する。

Build成功やADMIN WorkerのBuild成功だけでは、共同編集WorkerのProduction Versionが更新された証拠になりません。Versionと配信率の確認ができない間は、共同編集Workerの変更を配信済みと扱いません。
