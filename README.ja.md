[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>仕事をしたのはエージェント。何が変わり、何を自分が決めるのかを、マップで確かめます。</strong></p>

<p align="center">
  Ontology Atlasは、AIエージェントに任せた仕事のためのデスクトップアプリです。<br />
  自分のコードのマップを、顧客企業の中で働くときはその会社のチームとシステムのマップを、あなたとエージェントが一緒に手元のフォルダのMarkdownファイルとして積み上げます。依存関係ごとに、つながる理由を書き添えられます。
</p>

<p align="center">
  <a href="https://ontologyatlas.com/ja/download/"><strong>ダウンロード</strong></a> ·
  <a href="https://ontologyatlas.com/ja/guide/">ガイド</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![Atlas のマップを映す 9 秒のループ：Vault validation ケイパビリティを選ぶと、それが依存するものとそれを使うものへの線が光り、パネルが開いてその名前が並ぶ](docs/assets/readme/map-select.gif)

## なぜ Atlas か

コーディングエージェントがコードを変える速さは、チームが頭の中に全体像を保てる速さを超えています。Atlas はその全体像をコードのそばに置きます。各部分が何のためにあるのか、どのファイルが実装しているのか、何が何に依存しているのか、そしてまだ誰も知らないことは何か。エージェントはタスクの前にそれを読み、タスクの後に更新を提案します。あなたは変更ごとに Markdown の diff を見て、そのまま残すか、直すか、却下します。

- **エージェントは文脈を持って作業を始められます。** Claude Code、Codex、Cursor、Antigravity が MCP 経由で、タスクに関わる概念、コードパス、依存関係、未解決の問いを読み取ります。
- **記録はあなたのものです。** `atlas/` フォルダに概念ごとに 1 つの Markdown ファイルがあり、コードと同じように Git® でバージョン管理とレビューを行います。
- **何が正しいかはあなたが決めます。** エージェントによる変更はすべて Markdown の diff として残り、そのまま残すか、直すか、元に戻すかを選べます。アプリ内のチャットでは、エージェントはあなたの設定どおりに確認し、フォルダで変えた Markdown ファイルと、編集ツールで直したほかのファイルのほとんどは元に戻すで取り消せます。
- **分からないことは分からないと示します。** マップ上の線は宣言された関係であり、実行時の影響の証拠ではありません。根拠がなければ「安全」ではなく「不明」と表示されます。

コードグラフ、Wiki、Obsidian、`CLAUDE.md` とは何が違うのか。[Atlas との比較](https://ontologyatlas.com/ja/guide/atlas-compared/)にまとめ、相手のツールのほうが向いている場面も書いています。

## クイックスタート

1. **インストール**: [ダウンロードページ](https://ontologyatlas.com/ja/download/)からアプリを入手します。
2. **フォルダを開く**: Atlas はフォルダ内の Markdown をその場で読むか、リポジトリに `atlas/` フォルダを新しく作ります。何かを書き込む前に、必ずパスを表示します。
3. **エージェントを接続**: **エージェント** の **MCP接続** タブで、使っているツールの **接続** を押し、エージェントを再起動して、次のタスクについて質問してみましょう。

macOS（Apple Silicon）版は署名と公証済みで、アプリ内に MCP サーバーを同梱しています。Linux x64 版は glibc 2.35 以降（Ubuntu 22.04、Debian 12、Fedora）向けの `.deb`、`.rpm`、AppImage です。Windows x64 は未署名のベータ版です。Intel Mac と Arm Linux 向けのアプリはありません。[ソースのチェックアウトから MCP サーバーを実行](mcp/README.md#1-register-with-an-agent)してコーディングエージェントをつないでください。[Releases](https://github.com/wlsdks/ontology-atlas/releases) に、各バージョンのファイルとチェックサムがあります。GitHub で **Pre-release** と表示されたリリースはベータ版です。Mac と Linux のアプリは正式リリースにしか更新されないため、ベータ版は手動でインストールした人にだけ届きます。Windows のベータ版は自動では更新されません。

## 画面を見る

Atlas には 2 種類のフォルダがあります。コードのマップである **コード** と、顧客の組織のマップである **FDE** です。どの画面が出るかは、フォルダ内のファイルで決まります。

### コード：コードのマップ

エージェントの作業をコミットすると、文書に書かれたファイルがその後に変わった機能に、マップで印が付きます。

![このリポジトリ自身のオントロジーを描いた Atlas のマップで、Vault validation ケイパビリティを選んだところ。依存する概念と、それを使う MCP tool server へ光る線が伸び、右のパネルに依存する 4 つと使う側の 1 つが並んでいる](docs/assets/readme/topology-overview.png)

**マップ** — 概念を選ぶと、それが依存するものとそれを使うものへの線が光り、パネルが一つずつ名前を示します。フラットと神経網は、同じ概念の二つのビューです。[マップ](docs/features/map/README.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/neural.png" alt="マップの神経網ビュー：オントロジーを立体で描き、ケイパビリティを一つ選ぶと、それが依存するものとそれを使うものがパネルに並ぶ" /><br /><b>マップ · 神経網</b> — 同じ概念を、回して見られる立体として描きます。一つ選ぶと、何に依存し、何から使われているかがわかります。</td>
<td width="50%"><img src="public/gateway/projects.en.webp" alt="ドメイン：ドメインごとにケイパビリティと要素を収めたブロック、右に確認する文書、直近 7 日間の変更" /><br /><b>ドメイン</b> — プロジェクトの各ドメインに何があるか、書いた後にコードが変わった文書はどれか、今週何が変わったか。</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/library.en.webp" alt="Wiki：左に資料・記録・文書、中央に検索欄、その下に最近書いた Wiki ページ" /><br /><b>Wiki</b> — 文書を入れると、出典つきの Wiki ページが出てきます。一節を探し、ソースで確かめます。</td>
<td width="50%"><img src="public/gateway/harness.en.webp" alt="ハーネス：エージェントがこのリポジトリで読むファイルとサイズ、一覧の横に開いたスキルファイル" /><br /><b>ハーネス</b> — エージェントがこのリポジトリで読むもの、実行前に止められるもの、終了後に検査されるもの。</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/changes.en.webp" alt="マージ履歴：1 日にマージされた変更の数、それが触れたマップ上の概念、どの概念にも記録されていない変更" /><br /><b>マージ履歴</b> — 期間中に何がマージされ、マップのどの概念に触れたかを示し、その元のコミットとファイルへ進めます。</td>
<td width="50%"><img src="public/gateway/git.en.webp" alt="Git：左にコミット欄、四つのうち三つを選んだ未コミットのファイル、コミット履歴、右に概念の文書とコードとテストの変更行" /><br /><b>Git</b> — リポジトリ全体の変更を一行ずつ読み、ファイルを選んでコミットします。隣のタブでは、同じ履歴を概念ごとに読めます。</td>
</tr>
</table>

コードのフォルダには、次の機能もあります。

- **レビュー** の未検証タブは、概念の文書に記された未解決の問いを集めます。コードから答えられるものはエージェントが解き、残りはあなたの答えを待ちます。[未検証](docs/features/unknowns.md)
- **エージェント** では、コーディングエージェントを MCP で接続し、アプリ内で会話し、使うモデルを設定します。[エージェント](docs/features/agents.md)
- **マップにまだないコードの機能を追加する** を始めると、コードで見つかった機能がマップに載るか、あなたが止めるまで、エージェントに依頼を続けて送ります。
- **自動化** は決めた時刻にチェックを実行し、見つかったことを示します。**設定** › **オントロジーフォルダ** › **自動化** から開きます。[自動化](docs/features/automations.md)
- **ハーネス** の **改善** は Claude Code のセッションの様子からメモを最大 3 件提案し、**コンフリクト** はワークツリーのブランチのうち衝突するものを示します。どちらも macOS で動きます。[ハーネス](docs/features/harness.md)
- **意味検索** は、Wiki の中から別の言い回しや別の言語の一節も見つけます。あなたのコンピュータ上のモデルを使い、設定するまではオフです。[Wiki](docs/features/library/workspace.md)
- **作業** では、Claude Codeに仕事を任せられます。仕事ごとに専用のフォルダとブランチを使います（macOSとLinuxのみ）。どのエージェントがあなたを待っているか、それぞれがどのファイルで何をしているか、何がこのコンピューターを使っているか、まだマージされていないものは何かを示します。`g`、`w` の順に押すと開きます。[作業](docs/features/work-status.md)
- **確認待ち** は、あなただけが決められることを1か所に集めます。権限待ちで止まったエージェント、返事を待つ Claude Code のセッション、未決の判断が並び、各行からそれを決める画面が開きます。`g` のあと `y` を押します。[確認待ち](docs/features/for-you.md)

### FDE：顧客の組織のマップ

フォワードデプロイドエンジニアなど、顧客の組織の中で働く人のためのフォルダです。組織フォルダにコードはありません。あなたのメモと顧客から受け取った文書を入れると、コーディングエージェントが読んで記録を書き、記録ごとに、書かれたものか、聞いたものか、見たものか、いつか、正確な言葉は何かが残ります。どの説明を採るかはあなたが決めます。**新規作成** で **FDE** を選ぶと始まります。エージェントが読んだ内容は、そのエージェントの提供元に送られます。エージェント、自動化、Git の画面もあります。画像はサンプルのフォルダです。[組織](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="今日：最初に確かめることとその理由、日付の線に並ぶ約束、聞くべき質問" /><br /><b>今日</b> — 毎朝まず確かめること、期限が来る約束、誰に何を聞くか。</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="マップ：部署、席、システム、決定、約束が線で結ばれ、食い違う説明と遅れた約束に印が付いている" /><br /><b>マップ</b> — 誰が何を決め、行い、約束するのか、説明が食い違う所とまだ誰も知らない所。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="フロー：一つの仕事を担当者ごとに描いた画面。見たものは実線、文書にあるものは破線" /><br /><b>フロー</b> — 仕事が実際に誰の手を通ってどう流れるのか、各段階は見たものか、文書にあるだけか。</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="組織：誰が決め、持ち、行うかを示す組織図と、誰も受け持っていない決定" /><br /><b>組織</b> — 誰がどの席で何を受け持つか、そして会議ごとの準備。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="指標：目標ごとの数字、目標線とともに描いた指標、比較を確信できない理由" /><br /><b>指標</b> — 目標ごとの数字が動いたかどうか、その比較をどこまで信じられるか。</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="成果物：文書の記述と実際を並べ、出典を付けた報告書" /><br /><b>成果物</b> — エージェントが下書きする報告書、週次報告、作業範囲。一行ごとにフォルダと照らし合わせます。</td>
</tr>
</table>

## しくみ

```text
your-repo/
├── src/
└── atlas/                 ← コードと一緒にクローン、ブランチ作成、レビューする
    ├── project.md
    ├── domains/  capabilities/  elements/
    ├── sources/           届いたままの形で保管したドキュメント
    └── wiki/              それらから書いたページ。すべての事実に出典つき
```

FDE のフォルダは、記録を `organization/`、原本を `sources/`、下書きを `deliverables/` に置きます。これらも普通の Markdown です。

frontmatter に `kind:` を持つ Markdown ファイル 1 つが、概念 1 つです。概念は **プロジェクト**、**ドメイン**（長く続く責務）、**ケイパビリティ**（システムができること）、**要素**（2 つ以上のケイパビリティが共有する部品）のいずれかです。`uid` は変わらず、`slug` は現在のアドレスで、`path` はその概念が説明するコードを指します。次の例は、このリポジトリ自身のマップ [`docs/ontology/`](docs/ontology/capabilities/vault-graph-query.md) にあるファイルを短くしたものです。

```markdown
---
uid: 7c451ebd-9cd0-41a9-bc37-044affac786a
slug: capabilities/vault-graph-query
kind: capability
title: Vault graph query
domain: domains/meaning-layer
path: src-tauri/crates/mcp-server/src/tools/query_ontology.rs
dependencies: [capabilities/analysis-archive, elements/graph-compiler, elements/graph-engine, elements/project-meaning-receipt, elements/vault-file-store]
---

## Definition
Compiles the folder of Markdown files into one typed graph and answers
structural questions over it, so a person or agent can ask what a node touches
without opening every file.

## Excludes
- Writing anything back to the vault.

## Uncertainty
- The operation modules of the graph engine were read only at their headers.
```

マップ、文書、Wiki、Git の各画面はこれらのファイルを読み、エージェントも同じファイルを読みます。エージェントがよく尋ねる問いには、次の MCP ツールが答えます。

| タスクの前後にエージェントが尋ねること | ツール |
|---|---|
| この部分は何のためにあり、何を扱わないのか | `get_concepts` |
| 名前を変えたり削除したりする前に、何がここを指しているか | `find_backlinks` |
| この 2 つの概念はどうつながっているか | `query_ontology` の `path` |
| この変更は何に影響しうるか | `query_ontology` の `impact` |
| これはどこに書かれているか | `list_concepts({ mentions })` |
| いま作った・変えたものを記録する | `add_concepts`、`add_relations`、`patch_concept` |
| フォルダはまだ整合しているか | `validate_vault` |

サーバーを読み取り専用で登録すると、読み取りツールだけが公開されます（[MCP リファレンス](mcp/README.md#read-only-registration-oatlas_read_only)）。

エージェントがフォルダに届く道は 2 つあります。

- **MCP:** エージェントが Atlas の MCP サーバーを起動し、そのサーバーがディスク上のフォルダを直接読み書きします。アプリを閉じていても動きます。[エージェントを接続する](docs/guide/connect-agent.md) · [MCP リファレンス](mcp/README.md)
- **チャット:** Claude Code と Codex は、アプリ内のチャットでも動かせます。そのプログラムの設定とサインインをそのまま使い、フォルダーで変わったものは元に戻すボタンとともに表示します。[エージェント](docs/features/agents.md)

## 手元に残るもの、外に出るもの

- アカウント、Atlas のサーバー、テレメトリはありません。マップは、普通の Markdown として自分で選んだフォルダに残ります。確認のうえで Atlas がプロジェクト内に作る `atlas/` フォルダ、`~/Ontology Atlas` の下の新しいフォルダ、または自分で選んだ任意のフォルダです。
- 自分の API key やローカルモデルでモデルを呼び出す機能はオプトインで、呼び出しごとに宛先が `.ontology-atlas/llm-audit.jsonl` に記録されます。
- 接続したコーディングエージェントは、プロンプトと読み取った内容を自身のプロバイダーに送信することがあります。その送信は Atlas のログの対象外です。
- 新しいバージョンがあるかを確かめるため、アプリは ontologyatlas.com の公開ファイルを1つ読みます。このリクエストにファイル、フォルダ名、アカウントは含まれません。設定 › 情報 でオフにできます。

[信頼について](docs/guide/trust.md) · [セキュリティ](SECURITY.md)

## 制限

- **アプリ内のチャットでは、エージェントはあなたの設定が許す範囲で書き込み、フォルダで変えた Markdown ファイルと、編集ツールで直したほかのファイルのほとんどは元に戻せます。** Claude Code と Codex は、それぞれのあなたの設定どおりに確認します。API キーやローカルモデルで動くエージェントは、フォルダの Markdown を確認なしで書き込みます。Atlas のマップ用ツールで概念を削除または統合するときは必ず確認します。設定で**書き込みのたびに確認**をオンにすると、すべての書き込みを確認します。ただし、そのエージェントのあなたの設定やプロジェクトの設定が許可したコマンドは確認しません。MCP で接続したエージェントは、そのツール自身の権限ルールに従って書き込みます。[エージェント](docs/features/agents.md)
- **Atlas はインストールしたアプリでのみ使えます。** アプリは Apple Silicon の Mac 向け、Linux x64 向け、ベータ版の Windows x64 向けがあります。ブラウザではフォルダを開けず、Webサイトはマップを描きません。[ダウンロード](docs/features/download.md)
- **マージ履歴が読むのは公開 GitHub のプルリクエストだけです。** 明示的な操作で読み、一覧が一部だけになることがあります。非公開のプルリクエストは読みません。[変更ブリーフィング](docs/features/change-briefing.md)
- **Git のプルは、開いているフォルダに限らず、リポジトリ内のどのファイルでも変更することがあります。** [Git](docs/features/git.md)

## 現在の状況

Atlas はまだ初期段階です。私たちのベンチマークでは、Atlas を使うとより良い回答になることはまだ示せておらず、Atlas のほうが遅くなりました（[訂正記録](docs/benchmark/README.md#current-measurement-status)）。構築の試験とその失敗、限界は[構築の測定結果](docs/benchmark/CONSTRUCTION.md)にあります。

## ドキュメント

[Atlasとは](docs/guide/what-is-atlas.md) · [Atlas との比較](docs/guide/atlas-compared.md) · [最初の5分](docs/guide/first-five-minutes.md) · [コードから最初のマップを作る](docs/guide/from-your-repo.md) · [顧客の組織のマップを作る (FDE)](docs/guide/organization-folder.md) · [概念になるもの](docs/guide/what-becomes-a-node.md) · [つながり](docs/guide/relations.md) · [仕様](docs/ONTOLOGY-ATLAS-SPEC.md) · [機能](docs/FEATURES.md) · [アーキテクチャ](docs/ARCHITECTURE.md)

## コントリビュート

まず [CONTRIBUTING.md](CONTRIBUTING.md) をお読みください。外部からのプルリクエストはフォークから送ります。[AGENTS.md](AGENTS.md) は、人とエージェントが共通で従う取り決めです。

```bash
pnpm install
pnpm desktop:dev
pnpm checks:changed -- --run
```

`pnpm desktop:dev` はアプリを起動し、Rust ツールチェーンが必要です（[デスクトップ](docs/DESKTOP-MACOS.md)）。`pnpm dev` はブラウザでWebサイトのページだけを表示し、アプリのアドレスにはすべて、Atlas はインストールしたアプリで動くことを伝えるページが表示されます。

検査の選び方、プッシュ前の検査と CI、マージ、レーンの予算、リポジトリのコマンド一覧は[開発チェック](docs/DEVELOPMENT-CHECKS.md)にまとまっています。

インストール時には、同じパッケージの以前のバージョンより信頼の裏付けが少ない形で公開されたバージョンと、Git や URL から取得する依存パッケージを拒否します。設定と、急ぎのセキュリティ修正の取り込み方は [SECURITY.md](SECURITY.md#dependency-installs) にあります。

## Moru

Moru は Atlas のピクセルアザラシのキャラクターで、コンパスはアプリのシンボルです。[73 のモーション、16 のポーズと原本](assets/brand/moru/README.md)を同梱しており、そこにアプリで Moru が登場する場所と、描いたモーションのすべてがあります。

<p>
<img src="assets/brand/moru/animated/gif/authored/moru-wave.gif" width="128" height="128" alt="挨拶するMoru" />
<img src="assets/brand/moru/animated/gif/authored/moru-source-read.gif" width="128" height="128" alt="資料を読むMoru" />
<img src="assets/brand/moru/animated/gif/authored/moru-laptop-code.gif" width="128" height="128" alt="ノートパソコンでコードを書くMoru" />
<img src="assets/brand/moru/animated/gif/authored/moru-nose-balance.gif" width="128" height="128" alt="星を支えるMoru" />
<img src="assets/brand/moru/animated/gif/authored/moru-heart-gift.gif" width="128" height="128" alt="ハートを贈るMoru" />
<img src="assets/brand/moru/animated/gif/authored/moru-dance.gif" width="128" height="128" alt="踊るMoru" />
<img src="assets/brand/moru/animated/gif/authored/moru-pup-peek.gif" width="128" height="128" alt="子どもと遊ぶMoru" />
</p>

## ライセンス

[MIT](LICENSE)。サードパーティの告知は [NOTICE.md](NOTICE.md)、ライセンス全文は [public/third-party-licenses.txt](public/third-party-licenses.txt) にあります。ピクセルマスコットとその出典については[ブランド](docs/design/brand.md)をご覧ください。
