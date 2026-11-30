# ADMINリポジトリのセキュリティ状況

確認日: 2026-11-30  
対象: GitHub `Atlasez/Admin-Atlasez` の `main` と、ADMINのGitHub Security設定。

## GitHub Security設定

2026-11-30の監査で次を有効にしました。

- Dependabot dependency alerts
- Dependabot security updates
- Secret Scanning
- Secret Scanning push protection

Secret Scanningの確認時点でopen alertは0件でした。非provider pattern検出とsecret validity checksは無効です。CodeQLは`.github/workflows/codeql.yml`で継続実行します。

## 依存関係の監査範囲

ルート、`prototypes/xai`、`prototypes/admin-ui-review`、`versions/v1`をそれぞれ`npm audit --audit-level=moderate`で検査します。CIにも4つの監査を設定しました。今回のロックファイル更新後は、4つとも0件です。

`versions/v1`は履歴用のソースですが、ローカル再ビルド手順があるため、依存関係を残してロックファイルと監査対象を維持します。

## 未完了の運用項目

ADMIN D1の日次backupはまだ有効化していません。R2設定・GitHub Environment資格情報・通知先・実backupの隔離restoreが必要です。D1 Write tokenの発行とexport中に両サイトのqueryが一時停止し得る点には所有者の個別承認が必要です。進捗と停止条件は[ADMIN D1復旧手順](ADMIN_D1_RECOVERY.md)に記録します。
