# コード署名ポリシー

コード署名は、ファイルを誰が配布したか、その後に変更されていないかを示します。このページでは、Ontology Atlasのダウンロードファイルの署名方法、署名の対象、承認する人を説明します。

## システムごとの署名

- **Windows x64**: まだ署名されていません。オープンソースソフトウェアに無料で署名する[SignPath Foundation](https://signpath.org)がこのプロジェクトの署名を用意し、2026-12-14にテスト用証明書での署名に成功しました。正式な証明書はまだ発行されていません。発行されるまでは署名なしで配布し、実行前にSmartScreenが警告を出すことがあります。
- **macOS**: このプロジェクトのApple Developer IDで署名し、Appleの公証を受けています。
- **Linux x64**: `.deb`、`.rpm`、AppImageはAtlasのアップデート用の鍵で署名され、アプリはアップデートをインストールする前にこの署名を確認します。

正式な証明書が発行され、その証明書で署名したリリースが出ると、Windowsのファイルには次の内容が適用されます。

> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org)

それ以降、Windowsでは発行元がSignPath Foundationと表示されます。

## 署名の対象

[公開リポジトリ](https://github.com/wlsdks/ontology-atlas)からGitHub Actionsがビルドしたファイルだけに署名します。第三者のプログラムに、このプロジェクトの名前で署名することはありません。Windowsの署名が始まったら、リリースの署名リクエストごとに人が承認します。

## 担当者

- **コミッター、レビュアー**: [wlsdks](https://github.com/wlsdks)。ほかの人からの変更は、レビューしてからマージします。
- **署名リクエストの承認者**: [wlsdks](https://github.com/wlsdks)

## プライバシー

Atlasにはアカウントも、テレメトリも、バックエンドサーバもなく、フォルダをアップロードすることもありません。[データ、プライバシー、安全性](/guide/trust)に、オフにできるアップデートの確認を含むすべての外部接続と、ダウンロードしたファイルの確認方法、アプリの削除方法があります。

## 問題を報告する

署名されたファイルに不審な点がある場合や、マルウェアのような動作をする場合は、[SECURITY.md](https://github.com/wlsdks/ontology-atlas/blob/main/SECURITY.md)に従って報告してください。
