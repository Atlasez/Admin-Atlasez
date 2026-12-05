# ADMIN 総合監査 — 2026-12-03

## 対象と方法

GitHub `Atlasez/Admin-Atlasez` の `main` SHA `00e7d15b4468261201d3d381721d0eff9949ea6a` を基準に、隔離worktreeでソースと設定を確認しました。公開エンドポイント、`build-info.json`、HTTP/HTTPS応答、応募受付の公開状態は読み取り専用で確認しました。Cloudflareの保存操作、Worker配信、D1操作、応募受付の再開は行っていません。

前回の総合監査は[2026-12-02の記録](ADMIN_AUDIT_2026-12-02.md)にあります。この記録では、配信整合性、公開状態、ログの個人情報リスク、未解決の運用ゲートを更新します。

## 結果

| 領域                     | 確認結果                                                                                                                         | 判定                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 本番コードのSHA          | 公開 `build-info.json` は `00e7d15b4468261201d3d381721d0eff9949ea6a`、`main`、`admin` targetを示し、確認したmainと一致           | この確認範囲ではコードと公開build-infoの不一致なし                                                         |
| 応募受付                 | 公開状態APIは `open: false`。公開設定は `intakeEnabled: false` で、Turnstile site keyは空                                        | fail-closed。受付再開は未実施                                                                              |
| 応募画面の匿名境界       | 未認証の `/apply/` はGoogleログインへ転送                                                                                        | 画面表示は認証境界の内側。認証済み利用者の受入は未確認                                                     |
| HTTPS / response headers | HTTP要求はWorkerの308でHTTPSへ転送。HTTPS応答にHSTS、`nosniff`、`Referrer-Policy`、`X-Frame-Options`、`Permissions-Policy`を確認 | HTTPの最初の要求をWorkerより前に転送するCloudflare edge設定は読み取り確認できず、要確認                    |
| Content Security Policy  | 確認したHTTPS応答にCSP headerなし                                                                                                | 既存画面のinline script、preview、TikZ依存を棚卸しし、Report-Onlyと受入を経てから設定が必要                |
| 例外ログ                 | Workerと対象ブラウザー画面で例外オブジェクトを直接記録していた箇所を安定したエラー分類値へ変更。例外message/stackは記録しない    | コード上の個人情報漏えい経路を縮小。未変更画面・本番ログの遡及削除は別途確認が必要                         |
| npm依存監査              | root、`prototypes/xai`、`prototypes/admin-ui-review`、`versions/v1`のmoderate以上は0件                                           | 確認した依存監査で脆弱性報告なし                                                                           |
| GitHub CI / CodeQL       | 対象mainのCIとCodeQL workflowは成功                                                                                              | 成功状態を確認。branch protection設定のAPI読取はintegrationから403となり、必要レビュー数等は独立確認できず |
| D1 backup / restore      | `admin-d1-backup` のCloudflare R2資格情報と有効化は確認できず、R2画面はNo Access。定期backupと実R2からの隔離restoreは未実証      | 運用上の重大な未完了項目。資格情報・保存先・通知・restore受入まで有効化しない                              |

## この作業で用意した変更

- `safeErrorCategory`を追加し、よくある例外型を固定カテゴリへ変換します。エラーのmessageやstackは返しません。
- ADMIN WorkerのDiscord同期、記事編集/公開、共同編集、バックアップ/状態同期、定期処理のcatch loggerと、学習マップ/記事管理画面のloggerから生の例外オブジェクトを除去します。
- Workerのrequest-level loggerも共通分類関数を使うよう統一します。
- 合成のメールアドレスと例外messageを使い、分類関数が内容を返さないことをunit testで確認します。

## 未解決事項と停止条件

1. Cloudflare権限が戻ったら、zoneのHTTPS強制設定を読み取り確認し、未設定なら値・影響・復旧方法をPRでレビューしてから設定します。HTTPのroot/deep URLでedge redirect、HTTPSのHSTS、主要ADMIN画面を確認します。
2. CSPはscript/style、同一origin preview、外部renderer、OAuth経路を棚卸しし、Report-Onlyと認証済みChrome受入を実施してから強制します。
3. 応募再開はTurnstile keyの登録、受付mode/GO設定、応募メール/Discord動作、運営の受入確認が揃うまで行いません。現在の公開状態は閉鎖です。
4. D1 backupは専用R2とlifecycle、資格情報、通知担当・代理、非export preflight、所有者のD1 export影響承認、実backupのread-back、隔離restore、RPO/RTO受入が揃うまで有効化しません。
5. 開いているPRはmigration/backup gate、古いbase、またはCI失敗が残るものを確認し、自動Mergeしません。GitHub APIではbranch protectionの設定値を読めなかったため、保護設定が有効と断定しません。

この監査では本番Worker、Cloudflare settings、D1 schema/data、R2 bucket、Route、Version、cache、GitHub mainへ変更していません。PRと検証を通さないローカル成果物を本番配信しません。

## 検証

隔離worktreeで次を確認しました。

- `npm run verify:deploy-config`: 成功。ADMIN・公開Worker・共同編集Workerのtarget設定を検証。
- `npm run check`: 458 files、0 errors、0 warnings、8 hints。
- `npm run lint`: 成功。
- `npm test`: 103 files / 926 tests passed。
- 4つのnpm projectで `npm audit --audit-level=moderate`: いずれも0 vulnerabilities。
- `npm run format:check` と `git diff --check`: 成功。
- 指定のADMIN targetで `npm run build` と `npm run verify:build-info`: 成功。build-infoは基準main SHA `00e7d15b4468261201d3d381721d0eff9949ea6a`と一致。Build中に既存chunk size warningが1件出ました。

本番へのdeploy、Cloudflare設定保存、D1/R2操作、Route/Version/cache変更は実施していません。
