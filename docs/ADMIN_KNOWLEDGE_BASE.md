# Atlasez ADMIN 運用ナレッジベース

この文書は、Atlasezの管理担当者が交代しても、サイトを安全に運用・復旧できるようにするための正本です。
実装の細部は各専門ドキュメントを参照し、ここでは「どこを見ればよいか」「何をしてはいけないか」「障害時にどう戻すか」をまとめます。

## 1. 正本と本番構成

### GitHub

アプリケーションの正しいリポジトリは次の1つです。

- [Atlasez/Admin-Atlasez](https://github.com/Atlasez/Admin-Atlasez)

`Atlasez/atlasez`など、名前が似ている別リポジトリは本番アプリの正本ではありません。
記事・画面・Worker設定を変更するときは、必ずこのリポジトリの`main`から作業ブランチを作成します。

### Cloudflare

本番はPagesではなくCloudflare Workersです。

| 用途                   | Worker          | URL                                               | D1                |
| ---------------------- | --------------- | ------------------------------------------------- | ----------------- |
| 公式サイト・学習サイト | `atlasez01`     | `https://atlasez.org` / `https://www.atlasez.org` | `atlasez-reports` |
| 運営用サイト           | `atlasez-admin` | `https://admin.atlasez.org`                       | `atlasez-reports` |

両WorkerのCloudflareアカウント、D1、ルートは`wrangler.jsonc`と`wrangler.admin.jsonc`に固定しています。
認証トークン、OAuth Client Secret、Resend APIキーなどの秘密情報はGitHubやこの文書へ保存しません。

### データの責任範囲

- GitHub: ソースコード、記事、画面、設定、マイグレーション
- D1 `atlasez-reports`: 閲覧統計、問題報告、応募、コメント・編集関連の運用データ
- Cloudflare Worker: 認証、API、メールキュー、タスク、動的な管理画面
- Google Search Console: 検索インデックス・検索流入の外部レポート
- Resend: 応募受付・運営通知・受け入れ通知のメール配送

## 2. 通常のデプロイ

作業前に、別の一時コピーや古いcloneではなく、このリポジトリの最新`main`から作業します。

```bash
git fetch admin main
git switch main
git pull --ff-only
git switch -c codex/<変更内容>
npm ci
npm run verify:deploy-config
npm run check
npm run format:check
npm test
```

公開サイト・学習サイトの通常配信は、正本repository `Atlasez/Atlasez01` の`main`を対象にしたCloudflare Workers Buildsから行います。このrepositoryの`npm run deploy:public`はローカルから直接配信するため、通常運用では使いません。公開サイトの運用手順は[公開repositoryのデプロイ手順](https://github.com/Atlasez/Atlasez01/blob/main/docs/DEPLOYMENT.md)を参照してください。

ADMIN本番の通常経路は、GitHub `Atlasez/Admin-Atlasez`のProduction branchを`main`に固定したCloudflare Workers Buildsだけです。PRのCI成功後、通常の変更手順に沿ってレビュー完了を確認し、Build側でも検証を実行します。GitHub branch protectionのrequired approving reviewsは0を維持し、レビュー承認を必須化しません。`.github/workflows/deploy-admin-from-github.yml`は検証専用で、ADMIN成果物とdry-runを確認するだけです。Cloudflareへの書き込みは行いません。D1 migrationは自動適用せず、新Workerに必要なmigrationのバックアップ・レビュー・適用記録を先に完了します。`npm run deploy:admin`はWorkers Buildsが使えない緊急時に限り、cleanな`main` checkout、正本remote main由来、レビュー済みSHAの明示指定、別途の実行承認が必要です。固定Worker・Build/Deploy command・切替手順は[`ADMIN_DEPLOYMENT_POLICY.md`](ADMIN_DEPLOYMENT_POLICY.md)と[`ADMIN_WORKERS_BUILDS_RECONCILIATION.md`](ADMIN_WORKERS_BUILDS_RECONCILIATION.md)を参照してください。

ADMIN本番のWorkers Builds watch pathsとしてIncludes `*`、Excludes `docs/deployments/cloudflare-latest.json`を使います。Dashboardの値を確認するまでは反映済みと扱いません。同期Workflowは開いた同期PRが1件ならbranchを最新mainへ追従し、監査JSONだけを更新します。複数PRや監査JSON以外の差分・競合では停止し、自動Mergeはしません。設定手順と復旧条件は[`ADMIN_CLOUDFLARE_BUILD_WATCH_PATHS.md`](ADMIN_CLOUDFLARE_BUILD_WATCH_PATHS.md)、共同編集Worker専用Buildの設定案は[`ADMIN_COLLABORATION_WORKER_BUILDS.md`](ADMIN_COLLABORATION_WORKER_BUILDS.md)を参照してください。

デプロイ前のターゲット検証では、Wrangler設定を解析してWorker名・Cloudflareアカウント・ドメインルート・D1などの値を確認します。直近の配信照合は[デプロイ手順](DEPLOYMENT.md#2026-11-30の本番照合記録)を参照してください。
検査に失敗した場合は、設定を手で書き換えて続行せず、正しい設定ファイルを確認してください。
CIにも同じ検査が入っています。

## 3. デプロイ後のChrome確認

ログイン済みChromeで、最低限次を確認します。

1. `https://atlasez.org/` と`https://atlasez.org/atlas/ja/`が表示される
2. `https://admin.atlasez.org/admin/portal/`にログインできる
3. メンバー用サイトに「タスク管理」「カレンダー」「マイページ」「管理」がある
4. `https://admin.atlasez.org/admin/member-calendar/`でカレンダーが表示される
5. `https://admin.atlasez.org/admin/manage/?project=atlas`で次が表示される
   - 権限管理
   - 運営メンバー管理
   - ジャンル・役割管理
   - 運営内自己紹介の承認
   - 問題報告
   - 閲覧統計
   - 応募管理
6. 編集画面を開き、記事一覧・本文・プレビュー・コメントが読み込まれる

公開サイトの機械的な確認:

```bash
curl -fsS https://atlasez.org/robots.txt
curl -fsS https://atlasez.org/sitemap-0.xml
```

## 4. 現在の管理画面の構成

### メンバー用サイト

- `/admin/portal/`: メンバー向けトップ。参加中プロジェクト、カレンダー、タスクを表示
- `/admin/member-calendar/`: 全プロジェクト横断のカレンダー
- `/admin/member-tasks/`: 全プロジェクト横断のタスク
- `/admin/member-profile/`: 基本情報とプロフィール
- `/admin/manage/?project=atlas`: 対象プロジェクトの管理トップへ直行

「管理」はプルダウンで開く方式ではなく、管理トップへ直接移動する設計です。
プロジェクト固有の管理機能は、対象プロジェクトの管理トップに置きます。

タスクは担当者ごとに着手状態と完了確認を記録します。通常タスクは担当者と依頼者、または担当者2人が完了確認すると完了になります。応募処理・初回参加などの自動作成タスクは、単独で対応する設定がある場合に限り担当者1人の確認で完了します。タスク一覧と編集画面では確認状況と必要な確認ルールを表示します。

### 学習サイト運営管理

- `/admin/articles/`: 編集・フィードバックの記事一覧
- `/admin/editor/?document=<ID>`: 記事編集スペース
- `/admin/applications/?project=atlas`: 運営参加応募の確認
- `/admin/permissions/?project=atlas`: 権限管理
- `/admin/member-management/?project=atlas`: 運営メンバー管理
- `/admin/genre-roles/?project=atlas`: ジャンル・役割管理
- `/admin/reports/?project=atlas`: 問題報告
- `/admin/analytics/?project=atlas`: 閲覧統計
- `/admin/calendar/?project=atlas`: 学習サイト運営のカレンダー
- `/admin/operations/?project=atlas`: 学習サイト運営のタスク・進捗

問題報告と閲覧統計、進捗報告とTodoは別ページです。管理トップのカードから開きます。

## 5. 記事編集の運用知識

記事の版・公開状態・一覧と編集画面の一致・公開失敗からの復旧に関わる変更は、[`ADMIN_DESIGN_HARNESS.md`](ADMIN_DESIGN_HARNESS.md)の状態表と回帰チェックリストに従います。記事編集の画面動作と公開手順は[`EDITORIAL_WORKSPACE.md`](EDITORIAL_WORKSPACE.md)を参照してください。

- 本文、プレビュー、執筆メモ、コメントは編集スペース内の枠として扱う
- 個別記事への問題報告は編集画面の「この記事への問題報告」から確認でき、対応状況や運営メモは記事IDで絞り込んだ問題報告一覧で更新する
- プレビューは独立スクロール領域で、下端まで表示できることを確認する
- ロックした本文範囲は薄い赤でマーキングされる
- コメントの返信は横方向に伸ばさず、縦方向に並べる
- 選択範囲は初回自動登録、2回目以降は同じ1つ目の範囲を自動更新する
- コメントはタグ・確認状態・検索語で絞り込める
- コメントの状態は「確認済み」「未反映」「反映済み」。投稿者と対応者の双方が反映済みにすると解決済みになる
- フィードバック依頼は常時表示し、複数人を指定できる。キャンセル時に依頼先を必須にしない
- 枠の移動・別窓化では、元の段の空き枠を詰め、段の分割状態を自動的に再計算する
- 戻る操作の遷移先は学習サイトトップではなく編集・フィードバック一覧
- 保存前の非表示フォーム項目をブラウザの必須入力検証対象にしない
- 漢字・古文／漢文・点字の執筆支援は編集画面の本文欄「挿入・数式設定」内に置く。運営メニューには追加しない。詳細は[ADMIN_JAPANESE_ARTICLE_TOOLS.md](ADMIN_JAPANESE_ARTICLE_TOOLS.md)を参照

### Markdown・数式・マクロ

- インライン数式: `$...$`
- 表示数式: `$$...$$`
- 命題・定義などの枠: `/help`で現在使える記法を確認
- LaTeXマクロは組み込みプリセット、自作プリセット、複数プリセットをまとめたグループを使用できる
- 自作マクロ・参考文献・TikZの詳細は[EDITORIAL_MEDIA_AND_LATEX.md](EDITORIAL_MEDIA_AND_LATEX.md)と[TIKZ_RENDERER.md](TIKZ_RENDERER.md)を参照

## 6. 応募・メール運用

応募フローは基本情報とプロジェクト固有情報を分離します。基本情報入力済みの人は、応募先プロジェクトのフォームへ進めます。
複数プロジェクトへの応募を妨げないよう、応募フォームへの導線は応募済みの人にも表示します。

応募1件ごとに、応募データ・対応タスク・通知を独立して作成します。応募が連続しても1件に上書きしません。
メール設定と送信元ドメインの設定は[APPLICATION_EMAILS.md](APPLICATION_EMAILS.md)を参照してください。

秘密情報の登録例:

```bash
npx wrangler secret put RESEND_API_KEY --config wrangler.admin.jsonc
```

値をチャット、Issue、Markdown、`wrangler*.jsonc`へ貼り付けないでください。

## 7. 障害対応

### 管理トップからカレンダーや応募管理が消えた

1. `git log`、公開`build-info.json`、Cloudflare Versionのデプロイ元SHAを照合する
2. `npm run verify:deploy-config`とGitHub `main`のCI状態を確認する
3. PRのCI成功・レビューとD1 migration前提を確認し、正常接続済みのWorkers Buildsでレビュー済みmain SHAの配信完了を確認する
4. Workers Builds未接続・内部エラー・CI失敗・SHA不一致なら配信を止めてIssueへ記録する。緊急時の例外は[`ADMIN_DEPLOYMENT_POLICY.md`](ADMIN_DEPLOYMENT_POLICY.md)の承認・ガード条件を満たす場合だけ実施する
5. Chromeで`/admin/portal/`と`/admin/manage/?project=atlas`を確認し、古い一時cloneや別アカウントのWorkerを使わない

### 記事が開けない

1. 管理Workerの認証状態を確認する
2. ブラウザのConsoleで最初のAPIエラーを確認する。後続の表示エラーだけを原因と判断しない
3. `/admin/articles/`から記事IDを再確認する
4. D1マイグレーションの適用漏れを確認する
5. 記事本文を変更する前に、Workerのバージョンと直近のデプロイ差分を比較する

### 保存時に「必須項目を確認」と表示される

非表示のカスタムプリセット・参考文献入力欄が`required`のままになっていないか確認します。
フォームを開いていない入力欄はブラウザ標準の必須検証対象から外し、保存処理側で実際に入力された項目だけを検証します。

### 閲覧統計が空、または古い

管理Workerの`PUBLIC_ANALYTICS_ORIGIN`が`https://atlasez.org`になっていることを確認します。
Google Search Consoleの数値はクロール・API更新の遅延があるため、管理画面の保存済みスナップショットとリアルタイムの閲覧統計を分けて扱います。

### 検索インデックスの警告

サイトマップには`noindex`ページを含めないようにしています。Search Consoleの件数は再クロールまで古い状態を表示することがあります。
`robots.txt`、`sitemap-0.xml`、canonical、`noindex`の実配信を先に確認し、その後Search Consoleで検証を開始します。

## 8. 2026-08-27のデプロイ事故記録

### 発生したこと

調査中に取得した古い作業コピーを本番管理Workerへデプロイしたため、最新のカレンダー、管理メニュー、応募管理などが一時的に表示されなくなりました。
また、公開サイトの実ルートを持たない別CloudflareアカウントのWorkerへ公開版をデプロイしたため、統計・SEO確認先も一致していませんでした。

### 復旧

- 管理サイトを正しいアカウントの`atlasez-admin`へ再デプロイ
- 公開サイトを正しいルートの`atlasez01`へ再デプロイ
- Chromeでポータル、カレンダー、管理トップ、応募管理、閲覧統計を確認
- 正しいGitHubリポジトリへ現行コードを同期

### 再発防止

- `verify-deployment-config.mjs`を追加
- CIで本番ターゲット検証を必須化
- 公開サイトのdeployコマンドと、ADMINのmain正本・緊急時ガード方針を文書化
- Pages前提の古い説明を削除し、Workers構成へ統一
- PR #29で現行版を同期し、PR #30でデプロイガードをmainへマージ

この事故の教訓は、画面が存在するかだけでなく「どのWorker・どのアカウント・どのルートへデプロイしたか」を毎回確認することです。

## 9. 変更を加える前のチェックリスト

- [ ] 正しいリポジトリ `Atlasez/Admin-Atlasez` を開いている
- [ ] `main`の最新を取り込んでいる
- [ ] 変更対象がコードかD1かCloudflare設定かを分けている
- [ ] 個人情報・APIキー・OAuth秘密値をコミットしていない
- [ ] `npm run verify:deploy-config` が成功した
- [ ] `npm run check`、`npm run format:check`、`npm test`が成功した
- [ ] Chromeで対象画面を確認した
- [ ] デプロイ後に本番WorkerとURLが正しいことを確認した

## 10. 監査ログの保持とアーカイブ

操作履歴と権限変更履歴は、公開・承認・権限変更などの証跡としてD1に保存します。保持期限は作成から730日です。期限を過ぎた行は定期処理で`archived_at`を付与するだけで、物理削除や内容の書き換えは行いません。

通常の一覧は未アーカイブの履歴だけを表示します。管理者が過去の証跡を確認する場合は、操作履歴または権限変更履歴の「アーカイブを含む」を有効にしてください。アーカイブ済みの行は表示上区別されますが、通常の検索・カーソルページネーションと同じ条件で参照できます。

保持期間やアーカイブ方式を変更する場合は、`migrations/0102_admin_audit_log_archives.sql`と`AUDIT_LOG_RETENTION_DAYS`を同じPRで更新し、既存行を削除しないこと、復旧方法、D1容量への影響をPR本文に記録します。

## 11. 定期処理の監視

開発者モード `/admin/developer/` に、16種類の定期処理の実行結果と9種類の未完了キューを表示します。最後の成功・失敗、連続失敗、予定間隔を超えた結果未取得、担当者確認待ちを確認できます。実行記録や集計を取得できなければ未確認とし、正常や0件と推定しません。

導入には `0142_admin_scheduled_job_health.sql` が必要です。migrationは通常のbuild/deployから分離し、新Worker配信前に適用を記録します。表示の意味、並行実行、キューの集計基準、障害時の確認・復旧は [`ADMIN_SCHEDULED_JOB_MONITORING.md`](ADMIN_SCHEDULED_JOB_MONITORING.md) を参照してください。
