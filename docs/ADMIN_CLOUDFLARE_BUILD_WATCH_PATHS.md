# ADMIN Cloudflare Workers Builds watch paths

この文書は、固定本番Worker `atlasez-admin` のCloudflare Workers Builds設定を定める。対象はAccount `812021e62fa20465950b61be55dfe064`、repository `Atlasez/Admin-Atlasez`、Production branch `main`、root directory `/`だけである。Worker、route、binding、secret、D1、Deploy commandは変更しない。

実際の設定がこの値と一致することをCloudflare Dashboardで確認して記録するまでは、設定反映済みと扱わない。

## 本番設定値

Cloudflare Dashboardの `Workers & Pages > atlasez-admin > Settings > Build > Build watch paths` で次を設定する。

- Includes: `*`
- Excludes: `docs/deployments/cloudflare-latest.json`

Cloudflare Workers Buildsは通常、repository内のどの変更でもbuildする。この除外により、デプロイ履歴を記録するだけのJSON変更はADMIN Workerを再配信しない。ほかのファイルは引き続きbuild対象となり、Production branchは`main`のまま維持する。

Cloudflareは、pushに20 commit以上または3,000以上のファイル変更が含まれる場合にwatch pathの評価を省略してbuildする。そのため、監査同期workflowは古い同期branchへmainをmergeし続けず、各runで`main`から専用branchを作成し、更新された監査JSONの1 commitだけをPRにする。同期PRがすでに開いている間は次の定期同期を一時的に見送り、重複PRを作らない。

## 適用手順

1. この設定値、影響、復旧方法を記載したPRのCI成功と通常のレビューを完了し、mainへmergeする。
2. Cloudflareの固定ADMIN WorkerのBuild watch pathsだけを上記の値に変更する。保存前にAccount、Worker、repository、Production branch、root directoryが対象表どおりであることを確認する。
3. 本番Buildがこの設定変更だけでは起動しないことを確認する。設定保存だけを配信済みと扱わない。
4. 読み取り専用の同期workflowを実行し、mainから作られた1 commitの監査PRを確認する。差分が`docs/deployments/cloudflare-latest.json`だけで、Cloudflareの最新Deployment/Versionと公開`build-info.json`が説明できる場合に限りPRをmergeする。
5. merge後、WorkerのDeployment/Versionが変わらず、公開`build-info.json`のSHAがmainの祖先で、差分が監査JSONだけであることを読み取り専用で確認する。条件に合わない場合は成功扱いせず調査する。

この除外はGitHub CI、ADMINアプリのコード、Cloudflare API読み取り、D1 migrationには影響しない。同期workflowは引き続きCloudflare Scripts Read-only tokenを使い、Cloudflareへの書き込みを行わない。

## 復旧

監査JSON以外のmain変更でWorkers Buildsが起動しない場合、まずBuild watch pathsがIncludes `*`、Excludesが監査JSONの単一pathだけであることを読み取り専用に確認する。差分がこの対象以外ならCloudflare設定の修正を推測で行わず、PR/IssueにWorker、commit SHA、Build run、設定値を記録して停止する。

設定を元へ戻す場合は、同じ画面でIncludesを`*`、Excludesを空にする。以後の監査JSON PRも通常Build対象になり、同期PR mergeのたびに新しいDeploymentが作られるため、監査記録の再同期とbuild-info/Versionの再照合が必要になる。Worker、route、Deploy command、API token、D1を復旧目的で変更しない。

Cloudflareのwatch path仕様は[Workers Builds: Build watch paths](https://developers.cloudflare.com/workers/ci-cd/builds/build-watch-paths/)を参照する。20 commit以上・3,000以上の変更でpath matchingを省略する仕様を踏まえ、監査PRは毎回1 commitに保つ。
