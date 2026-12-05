# ADMIN総合監査 — 2026-12-02

## 範囲と基準

読み取り専用の本番状態と、canonical `main` の `e80bb95212429fafc2fa6e57022b869f1f2d3256` を基準に確認しました。コード修正はこの `main` から作った隔離worktreeで行い、既存作業ツリーの未コミット変更は触れていません。この監査作業ではCloudflare設定・Worker・D1へ書き込んでいません。

対象は `admin.atlasez.org` / `atlasez-admin`、共有D1、共同編集Worker、Workers Buildsの配信証跡、HTTPS、バックアップ、運用受入状態です。

## 所見

| 領域              | 観測結果                                                                                                                                                                                                | 判定                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 依存監査          | Wranglerのtest runtimeで使う `miniflare` が脆弱な `ws@8.21.0` を解決し、npm auditがHigh 3件（CVE-2026-140009）を報告しました。[修正版は8.23.0](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)です。 | `ws@8.23.0` をlockfileへ反映し、npm audit 0件を確認                                                         |
| ADMIN本体の配信   | 公開 `build-info.json` のSHAはmainと一致。`atlasez-admin` のProduction Versionは100%配信で、対象Workers BuildとCIも成功していました。                                                                   | この時点でソースと配信の不一致は確認せず                                                                    |
| HTTP              | HTTP要求がWorkerへ到達したとき、アプリ側でHTTPSへ強制されず、HTTPS強制設定も確認できませんでした。HTTPS応答にHSTSもありませんでした。                                                                   | リポジトリで308 redirectとHSTSを追加。Cloudflare edgeでのHTTP→HTTPS強制は未設定確認・適用が必要             |
| 配信監査同期      | 同期PRが開いている間、15分ごとの監査workflowが次の読み取りを止めるため、PRが長く開くと監査記録が古くなります。                                                                                          | 既存の監査PRをmainへ安全に追従させて更新するWorkflowへ変更。複数PR・非監査差分・他ファイル競合では停止      |
| 共同編集Worker    | `atlasez-editorial-collaboration` の稼働Versionは2026-09-12作成でしたが、`main` には2026-11-21の共同編集Version参照処理が含まれていました。ADMIN本体のBuildは別Workerを配信しません。                   | 個別Workers Buildsは未接続。ローカル構成検証・CI dry-runと設定案を追加。Production配信・Version更新は未実施 |
| D1 backup/restore | `admin-d1-backup` の有効化フラグとR2資格情報が未設定で、定期backupは無効です。過去のR2 preflightは資格情報不足で停止。実データのbackup・読戻し・隔離復元は未実証です。                                  | 共有D1 exportはquery停止の可能性があり、権限・保存先・保持・通知が揃うまで実行しない                        |
| 運用受入          | 最新の受入記録は限定公開をNO-GOとしており、role別Chrome受入、メール/Discord通知、backup/restore、担当者・連絡先の確定が残っています。                                                                   | Cloudflare修正だけでは受入完了にならない。intakeは停止状態を維持                                            |

## この作業で用意した変更

- ADMIN Workerが設定済み `ADMIN_PUBLIC_ORIGIN`（未設定時は固定ADMIN本番origin）へのHTTP requestを同一host/path/queryのHTTPS URLへ308で転送し、そのoriginのHTTPS応答にHSTS、`X-Content-Type-Options`、`Referrer-Policy`、同一originだけ許可するフレーム制限、不要な端末APIを無効化する`Permissions-Policy`を付ける。CloudflareのWebSocket upgrade responseは再構築しない。
- 同期Workflowが開いている監査PRを1件だけ最新mainへ追従させ、監査JSONだけの更新をpushする。差分がmainと一致したPRは閉じ、複数PRや無関係な変更では停止する。自動Mergeは行わない。
- Cloudflare target verifierに共同編集WorkerのAccount、script名、entrypoint、D1、Routeなし、preview無効、SQLite-backed class exportを追加する。CIで `npm run dry-run:admin:collaboration` を実行する。
- Wrangler/Miniflareが依存する `ws` を脆弱版から修正版へ更新し、lockfileと依存解決を固定する。
- GitHub Actionsのremote `uses:` を公式repositoryのfull commit SHAに固定し、全Workflowでtag参照へ戻らないことを単体テストで検証する。DependabotのGitHub Actions週次更新を維持する。
- 共同編集Worker専用Workers Buildsの設定案と初回受入項目を [`ADMIN_COLLABORATION_WORKER_BUILDS.md`](ADMIN_COLLABORATION_WORKER_BUILDS.md) に記録する。

Worker redirectはCloudflare edgeで最初のHTTP request自体を暗号化しません。ブラウザーが既にHSTSを記憶していない場合、その最初のrequestはHTTPのままです。Cloudflare権限が戻ったらzone側のHTTPS強制を有効化し、HTTP URL、HTTPS URL、主要画面を確認してください。HSTSは `includeSubDomains` を付けていません。

Content-Security-Policyはまだ設定していません。管理画面にはインラインスクリプト、同一originの編集preview、TikZ描画用の外部rendererがあります。依存originとscript/style hashを棚卸しせずに制限を入れると編集やOAuth画面を壊す可能性があるため、CSP Report-Onlyで計測し、認証・記事編集・画像/TikZ previewをChromeで確認してから強制する作業を残します。

## Cloudflare権限回復後に必要な作業

1. zone/edgeのHTTP→HTTPS redirectを設定し、`http://admin.atlasez.org/` と深いURLがHTTPSへ転送されることを確認する。認証済みChromeでHTTP応答にPIIがないこと、HTTPS応答にHSTSがあることも確認する。
2. [`ADMIN_COLLABORATION_WORKER_BUILDS.md`](ADMIN_COLLABORATION_WORKER_BUILDS.md) の専用Buildを設定する前にPRで値・影響・復旧方法をレビューする。Build SHA、対象Worker、Version ID、100%配信、記事共同編集の動作を確認する。
3. [`ADMIN_D1_RECOVERY.md`](ADMIN_D1_RECOVERY.md) に従い、R2 bucket・35日lifecycle・資格情報・GitHub Environment・通知担当を準備し、D1を読まないpreflightを通す。所有者のexport影響承認と最初の成功manifestが揃うまでbackup exportは有効化しない。
4. R2 backupのmonitor/read-backと隔離restoreを実証し、通知先、代理、RPO/RTO、復旧担当を記録する。D1 migration、Time Travel restore、Route変更、Version promoteは別個の明示承認と手順を要する。
5. 運営・役割別Chrome受入、メール/Discordの実運用確認、担当者と連絡経路の合意を完了してから受入判定を更新する。

## 検証・未実施

隔離worktreeで次を確認しました。

- `npm run verify:deploy-config` と共同編集Workerの `npm run dry-run:admin:collaboration`: 成功。dry-runはbundleを生成して終了し、配信しません。
- `npm run check`: 456 files、0 errors、0 warnings、8 hints。
- `npm run lint`、`npm run format:check`、`git diff --check`、同期branch scriptの `bash -n`: 成功。
- `npm test`: 102 files / 919 tests passed。
- `npm audit --audit-level=moderate`: 0 vulnerabilities。
- `ATLASEZ_BUILD_TARGET=admin SITE_URL=https://admin.atlasez.org BASE_PATH=/ npm run build` と `npm run verify:build-info`: 成功。local build-infoは基準main SHA `e80bb95212429fafc2fa6e57022b869f1f2d3256`を指し、refは作業branchです。Build中に既存bundle size warningが1件出ています。

本番へのdeploy、Cloudflareの設定保存、D1 export/migration/restore、backupの有効化、Versionのpromote/rollback、cache purge、Route変更は実施していません。
