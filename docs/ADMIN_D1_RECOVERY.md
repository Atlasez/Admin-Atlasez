# ADMIN D1のバックアップと復元検証

本番はAccount `812021e62fa20465950b61be55dfe064`、D1 `atlasez-reports` / `d5112a62-7ed6-49c8-b6a2-18ee2dbab678`。D1 exportはDB内容を変更しないが、Cloudflareの[Export API](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/export/)は大きなDBの処理中にqueryを受け付けられなくなる場合がある。Export APIにはD1 Write権限が必要で、restore・migrationとは別の本番影響操作として扱う。

**影響範囲:** 公開Worker `atlasez01` と運営Worker `atlasez-admin` は同じ本番D1を使う。Time Travel restoreは片方のアプリだけを戻す操作ではなく、公開応募・記事報告・ADMINの全データをDB全体で巻き戻す。Cloudflareの[Time Travel仕様](https://developers.cloudflare.com/d1/reference/time-travel/)によればrestoreは全データを上書きし、実行中query/transactionをcancelする。現在の本番DB `version` とTime Travel利用可能期間を、復旧時に読み取り確認する。Time Travelの最大保持はWorkers Paidで30日、Freeで7日だが、対象DBの実際のversion/planを確認するまで本番の保持範囲として決め打ちしない。

## 2026-11-30 運用決定と実装状況

- 所有者は日次export、専用R2 bucket `atlasez-admin-d1-backups`、35日保持を承認した。保存先は同じCloudflare Accountで、Cloudflare管理AES-256の保存時暗号化とTLSを使う。別Account災害から独立するbackupではない。
- mainに[#655](https://github.com/Atlasez/Admin-Atlasez/pull/655)で、main限定のWorkflow、固定本番Account/DB ID、SQL integrity/FK検証、R2書込み後のSHA-256/size read-back、成功manifest、26時間超の古いbackup検知が入りました。運用状況は[受入記録](#日次バックアップの受入記録)を参照してください。
- R2 `daily/` prefixに、Lifecycle rule ID `atlasez-admin-d1-backups-35-day-expiration`、expiration 35 daysをCloudflare側で設定する必要がある。R2 preflightはD1へ触れず一時markerを同prefixに書き、`HeadObject`の`x-amz-expiration`がこのrule IDと35日の期間を示さない限り失敗する。Cloudflareは期限時刻から通常24時間以内に削除すると説明しているため、保存期間は35日+最大約24時間となり得る（[R2 object lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)）。Lifecycle設定はbucket-level操作なので、GitHub Actionsへ管理用R2書込権限は与えない。
- GitHub Environment `admin-d1-backup` は存在します。[定期run](https://github.com/Atlasez/Admin-Atlasez/actions/runs/46209092532) では有効化フラグが無効でexportと監視をスキップ。[手動preflight](https://github.com/Atlasez/Admin-Atlasez/actions/runs/46241917220) はR2アクセスキーIDを取得できず停止しました。R2の保存先・保持設定と最初の成功manifestの実証が必要です。
- 26時間超チェックはGitHub Actions runを失敗させる設計で、運営者への通知先・通知受信は未設定/未実証。担当者と代理、RPO/RTO、隔離restore演習も未確定。
- Exportを有効化する前に、所有者はD1 Write権限のToken発行と、export中に両サイトのqueryが一時停止する可能性を個別に承認する。既存のCloudflare read-only deployment tokenを流用しない。R2 bucket/lifecycle・資格情報・Environmentを用意して、非exportのR2 preflightが通るまでD1 tokenをActions secretへ登録しない。
- 2026-11-30再監査でも`admin-d1-backup` Environmentの変数は空で、自動取得は無効だった。成功表示のある実行もexport/monitorの実施を意味しない。R2 keyがないため、本番exportの実取得、R2からの読戻し、日次backupの隔離復元は未実施。

## 日次バックアップの受入記録

GitHub Actionsの「ADMIN D1 encrypted backup」の実行サマリーで、自動取得の有効状態、事前確認・取得・監視の結果、今回確認できた取得時刻とR2の削除予定時刻、下表の通知先・最終隔離復元を確認します。取得時刻はR2への保存と読戻しを終えたrunまたは監視run、削除予定時刻は保管済みオブジェクトを検査した監視runに表示されます。

| 確認項目                     | 2026-11-30時点の記録                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 最終成功した日次バックアップ | 未確認。自動取得は無効                                                                                                                                                                      |
| R2の削除予定                 | 35日保持を承認済み。実設定と削除予定時刻は未確認                                                                                                                                            |
| 通知先と代理                 | 未決定。失敗通知と26時間超の通知を担当者が受信できるか確認が必要                                                                                                                            |
| 最終隔離復元                 | 2026-11-30に合成データで `npm run verify:admin-staging-migration` を再実行し、0141/0144の互換性、隔離SQLiteへの復元、integrity check、外部キー違反0件を確認した。日次R2保管分の復元は未実施 |
| 復旧目標                     | RPO 24時間・RTO 8時間は仮案。承認・実測は未完了                                                                                                                                             |

有効化前に、専用R2 bucket/lifecycleの作成・確認、GitHub EnvironmentへのR2専用資格情報の登録、非export preflight、隔離環境での復元時間とクエリ影響の測定、通知先と代理の受信確認を記録してください。秘密値をチャットやPRへ貼らず、EnvironmentのSecretsへ直接登録します。本番D1のexportは、D1 Write tokenと両サイトへの一時的な影響について所有者が個別承認した後に限ります。初回backup後は`restore-check`を手動実行し、取得済みR2 SQLを一時runner内のSQLiteへ隔離復元してintegrity/FKとmanifest hashを検証します。合成データの検証を実R2 backupの復元成功として記録しないでください。

## 2026-11-28 本番migration 0141の実施記録

- 固定Account/本番D1を明示したremote migration listでは、適用前の未適用migrationは `0141_application_intake_reconciliation.sql` のみ。0144は適用済みだった。
- 適用前に本番D1をFileVault有効の端末上の所有者限定ディレクトリへexportした。SQLは7,778,600 bytes、99 tables、SHA256 `f5b2457585a6ac2d9ee217b76bd7e02bd2ccb494a0f8dfd8396732c03e89ebdd`。export検証器はintegrity `ok`、foreign key violation 0を報告した。
- exportを別の隔離SQLiteへ実復元し、整合性と外部キーを検査してから0141を適用した。applications、email deliveries、archive requestsの行数、0144のmigration履歴、通知先backfill、JSON、index、受付照合markerを集計で確認し、すべて合格した。レコード値は表示・記録していない。
- D1所有者の明示承認後、固定本番D1へ0141を適用。直後のremote migration listは `No migrations to apply!`。read-backでは0141/0144と対象indexが存在し、marker、invalid JSON、missing backfillはいずれも0だった。
- exportと隔離復元ファイルは所有者限定の暗号化ローカル領域に保持している。受入完了までは削除せず、リポジトリ・Issueへ添付しない。この一回のmigration backupは定期backup、独立保管、RPO/RTOまたは全体復旧演習の達成を示さない。
- 本番Workerのdeploy、Route変更、Time Travel restoreは行っていない。これは11月28日時点の記録です。PR #649のその後の状況は[受入試験](ADMIN_READINESS_ACCEPTANCE.md)を参照してください。

## 2026-10-12時点の確認（履歴）

- 対象main SHA: `e63ab8b8ecca0dbe042e982fc19e9c3dffc7e370`。
- 固定Accountを明示したremote migration listは `No migrations to apply!`。migration適用はしていない。
- D1 Time Travel metadata取得は成功したが、bookmark値はこの監査記録へ転記していない。Time Travel metadataの存在は、独立した長期バックアップ、暗号化された外部保管、定期取得の成功、復元演習を証明しない。
- 本番実データのexport/download、保存先への転送、Cloudflare Time Travel restore、復旧時間の計測は行っていない。合成fixtureを用いたWrangler `--local` exportと新規SQLiteへのrestoreは2026-10-12に隔離実施した。詳細は下記の最新演習および[実運用準備監査](ADMIN_OPERATIONAL_READINESS_2026-10-12.md)を参照する。
- 2026-09-30/10-02のexport検証は履歴証拠であり、0130適用後を含む最新バックアップの存在や取得時刻を示さない。
- 公開側 `wrangler.jsonc` とADMIN側 `wrangler.admin.jsonc` のD1 bindingが同じdatabase IDを参照することを確認した。D1復元の停止範囲には両Workerと両サイトの利用者を含める。

担当者、代理、通知先、隔離復元演習は未決であり、RPO/RTOは未承認・未実測である。R2の日次頻度と35日保持のみ所有者が案として承認しているが、実際の保存先設定や成功は未確認である。下記の過去の演習数値は現在のSLO/backupとして扱わない。

ADMINの個人情報期限処理が稼働中D1の列を空化またはNULL化しても、過去のD1 Time Travel snapshotや取得済みexport内の値は自動で書き換わらない。バックアップコピーへのアクセス制限・保持期間・期限切れ削除は、稼働中D1上の保持処理とは別に決定し、公開説明にも区別を記載する。対象アカウントのTime Travel保持状態、過去snapshotの実削除時期、外部backupの有無は別途確認が必要であり、現在の確認結果から推定しない。

## 2026-10-12の合成データによる隔離演習

- 本番D1へ接続せず、`wrangler.admin.jsonc`とmigrationを一時ディレクトリへ複製し、Wrangler 4.149.0で明示的に`--local`を指定して現行migrationを適用した。
- `example.invalid`とSynthetic表記のみの8レコードを生成し、WranglerのSQL exportを別の新規SQLiteへ読み込んだ。export検証器は84テーブル、integrity `ok`、foreign key violation 0を報告。復元後はfixture 8/8件、対象4関係、`d1_migrations` sequence 120を確認した。
- 個人情報を含む実データ、Cloudflare remote export/restore、外部保存先への送信は使っていない。既存のignore対象`.wrangler/state`を削除せず保全した。
- この演習はローカルSQL exportの整合性と関係確認のみを実証する。最新本番backupの存在・時刻、外部暗号化保管、保持/削除、失敗通知、export負荷、RPO/RTO、Cloudflare Time Travelからの復元、Workerの段階再開は未検証である。

## 保存とローカル復元の検証

バックアップには会員・原稿等の非公開データが含まれる。リポジトリ・PRへ添付せず、所有者だけが読めるディレクトリへ保存する。Node.js 22.13以上を使う。

以下はDB運用担当が、取得時刻・D1負荷・export中のquery影響を承認済みの作業枠で確認した後に使う。保存先は新規のローカル保護ディレクトリに限る。既存ディレクトリを再利用しない。保存先、暗号化、閲覧者、保持/削除、失敗通知が決まっていない状態で実行・外部転送しない。

```bash
set -euo pipefail
BACKUP_DIR=/absolute/private/backup-directory
test ! -e "$BACKUP_DIR" || { echo "Backup directory already exists; stop and choose a new path." >&2; exit 1; }
umask 077
mkdir -m 700 "$BACKUP_DIR"
set -C
npx wrangler d1 time-travel info atlasez-reports --config wrangler.admin.jsonc --json > "$BACKUP_DIR/bookmark.json"
npx wrangler d1 export atlasez-reports --remote --config wrangler.admin.jsonc --output "$BACKUP_DIR/reports.sql" --skip-confirmation
chmod 600 "$BACKUP_DIR/bookmark.json" "$BACKUP_DIR/reports.sql"
node --input-type=module - "$BACKUP_DIR" "$BACKUP_DIR/bookmark.json" "$BACKUP_DIR/reports.sql" <<'NODE'
import { statSync } from "node:fs";
const [directory, bookmark, sql] = process.argv.slice(2);
for (const [path, expected] of [[directory, 0o700], [bookmark, 0o600], [sql, 0o600]]) {
  if ((statSync(path).mode & 0o777) !== expected) {
    throw new Error("Backup permissions are not private; stop and remove the unapproved copy securely.");
  }
}
NODE
node scripts/verify-d1-export.mjs "$BACKUP_DIR/reports.sql"
```

`BACKUP_DIR`がすでに存在する場合はコマンドを続行せず、新しい所有者専用パスを選ぶ。permission checkが失敗したexportを開いたり移送したりしない。`set -C`は既存の`bookmark.json`への上書きを防ぎ、SQLは新規ディレクトリ内へ作成する。

検証スクリプトはメモリ内SQLiteへSQL全体を復元し、`PRAGMA integrity_check`と`PRAGMA foreign_key_check`を実行する。内容・メールアドレス・行データは出力せず、ファイルサイズ、ハッシュ、テーブル数のみ報告する。これはSQL exportから復元できることの確認であり、CloudflareへのTime Travel復旧の実行試験ではない。

バックアップ時刻と検証結果を記録し、承認済みの暗号化ストレージへ保存する。保存先・閲覧者・保持期間が未決の場合、外部サービスへ自動アップロードしない。Time Travelの保持期間と現在利用可能なbookmarkは[公式仕様](https://developers.cloudflare.com/d1/reference/time-travel/)および対象DBの情報で確認する。

障害発生時に「復旧直前のexport」を無条件に開始しない。[Export API仕様](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/export/)では大きなDBのexport中にD1がqueryを処理できない場合があり、完了まで状態pollを続けないとexportがcancelされる。非本番でexport時間、D1 query影響、polling監視、失敗時処理を測り、障害中に開始する条件・中断基準・担当者を事前に定める。

## 障害時の本番復旧

1. 障害時刻、原因、固定Account/DB ID、影響するWorker、最後に成功した業務処理を記録する。PII・認証情報・メール本文をIssue/ログへ残さない。
2. 復旧は両Workerに影響する。別途承認済みの連絡/停止手順で、公開応募と記事報告、ADMINの更新操作、ADMIN 5 Cron、両WorkerのDeployを協調停止する。停止権限・実装済みの停止手段が確認できない場合はrestoreへ進まず、Cloudflare管理者と運営担当の指示を待つ。
3. 復旧前exportは、事前に合意した負荷条件・中断基準を満たす場合だけ取得する。export状態が分からない、query影響が基準を超えた、監視継続できない場合は処理を止め、代替として利用可能なbookmarkと時点を記録する。
4. 復旧候補時点と復旧によって失われる書込・応募・原稿を評価する。復旧時点のmigration/schema状態を確認し、現在稼働Workerが要求するtable/column/checkpointと互換するかADMIN担当・公開サイト担当が検査する。必要と推測したmigrationをその場で適用しない。
5. 固定DB ID、UTCの復旧時刻/bookmark、影響範囲、外部副作用、段階再開条件を二者でレビューし、本番restoreの明示承認を得る。Time Travel restoreは対象DB全体を上書きする破壊的操作として扱う。
6. 承認済みbookmarkを使って固定DBをrestoreする。コマンド/結果の `previous_bookmark` を復旧記録へ保存し、undoに使えることを確認する。Cloudflareはこのbookmarkからrestoreをundoできるとしている。出力を保存できない、固定DB/時刻/SHAが一致しない場合は操作を続けず停止する。
7. 復旧後、公開Worker・ADMIN Worker双方でschema/migration、応募とprofile、membership/permission、task/calendar、原稿/revision/audit、queue/checkpointを照合する。メール送信、Discord role/通知、GitHub PR/公開記事はD1外で起きている可能性があるため、provider/service側の実記録と突き合わせて二重送信・二重公開・欠落を処理する。
8. まず認証・読取画面と専用検証アカウントで受入し、運営代表・DB担当・公開担当が合意した順にCron、公開応募、記事報告、管理画面の書込みを再開する。実メール再送、Discord変更、記事公開・再公開は外部状態を確認した後に別判断する。

## 2026-09-30の検証結果

- 固定本番DBのSQL export: 10,870,981 bytes。
- SHA256: `4d6da9b1c7037c7f22abc350a9df9ec9cf39fbcc47286aacc114ea72273e5371`。
- 復元したテーブル数: 75。
- 整合性: `ok`、外部キー不整合: 0件。
- 本番D1の書き込み・restore・migration: 実施なし。
- 秘密データを含むexportと一時復元DBは検証後に削除。検証結果のみ記録。

## 2026-10-02の独立再検証

- 所有者のみ読み取り可能な既存exportを隔離SQLiteへ復元した。
- 10,872,416 bytes、SHA256 `71d00dd248479d2088d253486e704e536b9b48d755fbca1d44cd400b797f1ed8`。
- 75テーブル、integrity `ok`、外部キー不整合0件。
- データ行の出力、外部送信、本番restoreは実施なし。これは0120〜0123の適用前バックアップであり、最新状態のバックアップではない。

## 運用開始前に確定する運用案

| 項目     | 運用案                                                                                    | 現状                                           |
| -------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 一次担当 | 運営代表が固定DB、バックアップ日時、ハッシュ、復元結果を確認                              | 担当役割の案。代理担当者の指名が未完了         |
| 保存     | 所有者専用ディレクトリ（directory 700 / file 600）にSQLとbookmarkを保管。Gitに置かない    | 既存exportは専用保管。外部暗号化保管先は未確定 |
| 頻度     | 通常1日1回、migration/大規模変更の直前にも取得                                            | 定期実行は未設定。手動手順のみ                 |
| 保持     | 日次30世代、変更前exportは変更後の受入完了まで保持                                        | 案。自動削除は未設定                           |
| 目標RPO  | 24時間以内。Time Travelの使用可否と保持期間を個別に確認                                   | 定期取得未設定のため未達成                     |
| 目標RTO  | 4時間以内。候補復元・関連確認・承認・再開を含む                                           | メモリ内復元成功。実復旧所要時間は未実証       |
| 復元演習 | 月1回、隔離環境へ復元して整合性・権限・原稿版履歴・タスク・応募・プロフィールの関連を確認 | 今回はSQL整合性まで確認                        |

日次exportの成功だけで受入完了にしない。保存先の暗号化、運営代表と代理担当のアクセス、障害時の連絡先、失敗通知、保持・削除、復旧承認経路を記録してから運用する。承認されていない外部保存先へ会員データをアップロードしない。復旧の本番書き込みは上記の明示承認手順を守る。
