[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>「終わりました」とエージェント。「やり残しはこれです」</strong></p>

<p align="center">
  Ontology Atlasは、AIエージェントに任せた仕事のためのデスクトップアプリです。<br />
  頼みたいことを書くと、Atlasが専用のブランチとフォルダを作り、Claude Codeを始めます。止まると、やり残したこと、確かめていないこと、自分で決めたことをエージェント自身が書いた報告が、変わったファイルの上に出ます。
</p>

<p align="center">
  <a href="https://ontologyatlas.com/ja/download/"><strong>ダウンロード</strong></a> ·
  <a href="https://ontologyatlas.com/ja/guide/">ガイド</a> ·
  <a href="https://ontologyatlas.com/ja/changelog/">変更履歴</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![オンラインショップのコードを例に開いた、Atlasの作業画面。左に終わった仕事が1つと、まだ動いている仕事が3つ。中央はClaude Codeのターミナルで、変えた行とテストの結果が見える。右はその報告。やり残し1件、未確認1件があり、その下に変わったファイルが2つ並ぶ](public/gateway/overview/wide-report.en.webp)

<p align="center"><sub>オンラインショップのコードで作った例です。報告を書くのはエージェントです。Atlasは報告を頼んで表示するだけで、正しいかは確かめません。</sub></p>

## クイックスタート

1. **インストール**：[ダウンロードページ](https://ontologyatlas.com/ja/download/)からアプリを入れます。サインイン済みの [Claude Code](https://code.claude.com/docs/en/overview) とGitリポジトリが必要です。
2. **リポジトリを開く**：**参照**を押して選びます。マップはなくてもかまいません。`atlas` フォルダを作るか聞かれたら、**そのまま開く**を押してください。
3. **作業**を開き、頼みたいことを書いて**開始**を押します。Atlasがリポジトリの隣にブランチとフォルダを作り、そこでClaude Codeを始めます。いま開いているファイルはそのままです。
4. **結果を読む**：エージェントの報告は、やり残したことから始まります。変わったファイルはその下に出ます。ファイルを押すと変わった行が見えます。

仕事を任せることとチャットは、macOS、Linux、Windowsで使えます。Windowsではどちらも実際のエージェントで未確認で、代役を使った自動テストだけを行っています。詳しくは[どこで何が使えるか](#どこで何が使えるか)へ。

このような道具は、エージェント開発環境（ADE）とよく呼ばれます。Atlasが仕事を任せるのはClaude Codeと、GitHub Copilot、OpenCode、Antigravityです。後の三つで見えるのは、変わったファイルと自分で知らせる状態までで、検査の記録と報告はありません。Codexはチャットで使え、インストール済みのほかのエージェントは作業画面のターミナルで始められます。マップには、どのエージェントもMCPでつながります。

## できること

### いくつも任せて、どれが待っているかを見る

![返事を待つ仕事。ターミナルの上に実行したいコマンドがあり、今回のみ許可、拒否、代わりにすることを書く欄が並ぶ](public/gateway/overview/wide-asks.en.webp)

- **作業**は、仕事ごとにブランチとフォルダを分け、各エージェントがいま何をしているかを一覧にします。返事が要る仕事は黄色に変わり、実行したいコマンドとともに一番上に来ます。今回のみ許可するか、拒否するか、代わりにすることを書きます。変わったファイルは、マップで属する部分かフォルダの下に集まり、別の仕事も同じ部分を変えていれば知らせます。ターミナルと、すべてのワークツリーを並べたワークツリーの状況も横にあります。[作業](docs/features/work-status.md)
- **チケット**には、各エージェントがしようとしたことが、変えたこと、確かめたこと、残したことと並んで残ります。書くのはエージェントで、どこまで進んだかはGitから分かります。[チケット](docs/features/tickets.md)
- **メニューバー**（Mac）では、Atlasのウィンドウを閉じていても、待っているClaude Codeのセッションがあるかが見えます。任せた仕事がコマンドの実行を尋ねたら、そこで答えられます。パネルには、Macの使用状況と、Claude CodeとCodexのプランの使用量も出ます。[メニューバー](docs/features/menu-bar.md)
- **確認待ち**は、開いたフォルダで自分にしか決められないことを集めます。止まったエージェントと、文書に残る質問です。質問の下に答えを書くと、エージェントが記録します。[確認待ち](docs/features/for-you.md)
- **複数のプロジェクト**を一緒に開けます。プロジェクトの入ったフォルダを選ぶと、一つの画面にすべて並び、どれが待っているかが分かります。[すべてのプロジェクト](docs/features/all-projects.md)
- **このコンピュータ**（Mac）は、どのセッションやプログラムがCPU、メモリ、ポートを使っているかを見せ、マージ済みのワークツリーとビルドキャッシュを片付けます。[このコンピュータ](docs/features/this-computer.md)
- **Atlas Hand**（Mac）は、あなたが選んだMacのアプリをエージェントが使えるようにします。先にmacOSでの許可が必要です。[Atlas Hand](docs/features/atlas-hand.md)

### 受け入れる前に確かめる

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/review.webp" alt="レビュー：ある部分の説明がまだ正しいかという質問、説明が引用するコードの行、2つの答え" /><br /><b>レビュー</b> — コードが変わったあと、一度に一つの部分について、説明がいまも正しいかを尋ねます。文書が引用した行の前と後を見せます。</td>
<td width="50%"><img src="public/gateway/git.en.webp" alt="Git：未コミットのファイルとコミット欄、選んだファイルの変わった行" /><br /><b>Git</b> — リポジトリ全体の変わった行をすべて見て、ファイルを選んでコミットし、プルとプッシュをします。マップがなくても使えます。</td>
</tr>
</table>

レビューには、文書が確かめていないと記した行を集めた**未検証**と、前に見てから入った変更を集めた**マージ済みの変更**もあります。[レビュー](docs/features/change-briefing.md) · [Git](docs/features/git.md)

### コードが何のためにあるかを、マップに残す

エージェントに一度マップを作るよう頼むと、製品の部分ごとにMarkdownファイルを1つ書きます。何のためのものか、何を受け持たないか、どのコードが実装するか、何に依存するか、まだ誰も知らないことは何か。ファイルは自分のリポジトリにあるので、コードと同じようにGitでレビューできます。

![このリポジトリのマップでケイパビリティを1つ選んだ画面。依存先と、それを使うものへ線が伸び、パネルが一つずつ名前を示す](docs/assets/readme/topology-overview.png)

- **マップ**：部分を選ぶと、何に依存し、何がそれを使うかが見えます。線は誰かが書いた関係で、実行時に起きることの証拠ではありません。[マップ](docs/features/map/README.md)
- マップの横の**チャット**は、手元のClaude CodeかCodexを、自分の設定とサインインのまま動かします。フォルダで変えたものは、元に戻すボタンとともに出ます。[チャット](docs/features/map/agent-panel.md)
- **Wiki**は、コードの各部分がなぜ今の形なのかを、今ある行を書いたコミットの言葉で示します。誰も書き足す必要はありません。入れた文書を、行ごとに出典の付いたページにもします。[Wiki](docs/features/library/reasons-in-the-code.md)
- **ハーネス**は、エージェントがこのリポジトリで何を読み、何が行動の前に止め、何が結果を検査するかを見せます。macOSとLinuxでは、どのブランチどうしがぶつかるかも知らせます。[ハーネス](docs/features/harness.md)
- **自動化**は、決めた時刻にマップとWikiを点検し、見つけたことを知らせます。**設定** › **オントロジーフォルダ** › **自動化**から開きます。[自動化](docs/features/automations.md)
- **エージェント**は、手元のコーディングエージェントを一覧にし、MCPでつなぎます。Claudeアカウントごとのプランの使用量も見えます。[エージェント](docs/features/agents.md)
- **私の星座**は、この1年にエージェントと働いた日と、自分の最初の記録からどこまで進んだかを見せます。[私の星座](docs/features/my-constellation.md)

コードグラフ、Wiki、Obsidian、`CLAUDE.md` とは何が違うのでしょうか。[Atlas との比較](docs/guide/atlas-compared.md)に、そちらを選ぶべき場合も含めて書いています。

### 顧客の組織の中で働く（FDE）

フォワードデプロイドエンジニアなど、顧客の組織に入って働く人のためのフォルダです。このフォルダにコードはありません。

- **AIに教える**：見積書づくりのような仕事を一文で伝えます。Claudeが作り物の例で試し、分からないことを尋ねます。教えた仕事は同じ画面でも、別のAIでも使えます。[AIに教える](docs/features/teach-ai.md)
- **組織**：自分のメモと顧客の文書を入れると、エージェントが記録を書きます。書かれていたのか、聞いたのか、見たのか、誰がいつどんな言葉で言ったのかが残ります。どの説明が正しいかは自分で決めます。[組織](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="今日：最初に確かめることとその理由、日付の線に並ぶ約束、聞くべき質問" /><br /><b>今日</b> — まず確かめること、期限が来る約束、誰に何を聞くか。</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="マップ：部署、席、システム、決定、約束が線で結ばれ、食い違う説明と遅れた約束に印が付いている" /><br /><b>マップ</b> — 誰が何を決め、行い、約束するのか、説明が食い違う所とまだ誰も知らない所。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="フロー：一つの仕事を担当者ごとに描いた画面。見たものは実線、文書にあるものは破線" /><br /><b>フロー</b> — 仕事が実際に誰の手を通ってどう流れるのか、各段階は見たものか、文書にあるだけか。</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="組織：誰が決め、持ち、行うかを示す組織図と、誰も受け持っていない決定" /><br /><b>組織</b> — 誰がどの席で何を受け持つか、そして会議ごとの準備をまとめたブリーフ。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="指標：目標ごとの数字、目標線とともに描いた指標、比較を確信できない理由" /><br /><b>指標</b> — 目標ごとの数字が動いたかどうか、その比較をどこまで信じられるか。</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="成果物：文書の記述と実際を並べ、出典を付けた報告書" /><br /><b>成果物</b> — エージェントが下書きする報告書、週次報告、作業範囲。一行ごとにフォルダと照らし合わせます。</td>
</tr>
</table>

## どこで何が使えるか

| | macOS（Apple Silicon） | Linux（x64） | Windows（x64、ベータ） |
|---|---|---|---|
| 必要なもの | macOS 14以降、M1以降 | glibc 2.35以降（Ubuntu 22.04、Debian 12、Fedora） | Windows 10以降 |
| Claude Codeに仕事を任せる | はい | はい | はい（実際のClaude Codeでは未確認） |
| Claude Code・Codexとのチャット | はい | はい | はい（実際のエージェントでは未確認） |
| メニューバーの状態表示、Atlasの外で待つClaude Codeのセッション | はい | いいえ | いいえ |
| マップ、Wiki、チケット、Git、MCPでつないだエージェント | はい | はい | はい |
| レビューとマップで、つないだコードフォルダを読む | はい | はい | いいえ |
| 複数のClaudeアカウント、プランの使用量、ルールのバージョン | はい | はい | いいえ |
| このコンピュータ、Atlas Hand | はい | いいえ | いいえ |
| 署名 | Appleの署名と公証 | チェックサムと更新の署名 | まだありません。SmartScreenが警告したり、会社のPCやスマート アプリ コントロールで止められたりすることがあります |
| 自動更新 | はい | AppImageははい。`.deb` と `.rpm` はコマンドを1つ表示 | いいえ |

機能ごとの違いは[ダウンロードページ](https://ontologyatlas.com/ja/download/)で比べられます。Macでは、Atlasはログイン項目に登録され、設定 › 一般でオフにできます。AppImageにはlibfuse2（Ubuntu 24.04ではlibfuse2t64）も必要で、メニューには追加されません。Intel MacとArm Linux向けのアプリはありません。[ソースからMCPサーバーを動かして](mcp/README.md#1-register-with-an-agent)コーディングエージェントをつないでください。[リリース](https://github.com/wlsdks/ontology-atlas/releases)にすべてのファイルとチェックサムがあります。**Pre-release** と付いたリリースはベータで、アプリから勧めることはありません。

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

frontmatter に `kind:` を持つ Markdown ファイル 1 つが、概念 1 つです。概念は **プロジェクト**、**ドメイン**（長く続く責務）、**ケイパビリティ**（システムができること）、**要素**（2 つ以上のケイパビリティが共有する部品）、**文書**（文章で書いた説明）のいずれかです。`uid` は変わらず、`slug` は現在のアドレスで、`path` はその概念が説明するコードを指します。次の例は、このリポジトリ自身のマップ [`docs/ontology/`](docs/ontology/capabilities/vault-graph-query.md) にあるファイルを短くしたものです。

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
- **チャット:** Claude Code と Codex は、アプリ内のチャットでも動かせます。そのプログラムの設定とサインインをそのまま使い、フォルダで変わったものは元に戻すボタンとともに表示します。[エージェント](docs/features/agents.md)

## 手元に残るもの、外に出るもの

- **Atlasにはサーバーも、アカウントも、テレメトリもありません。** マップは自分で選んだフォルダのMarkdownで、Atlasがアップロードすることはありません。
- **エージェントは自社のサービスと通信します。** Claude CodeやCodexが読んだものと、あなたが書いたことは、ターミナルで使うときと同じくその会社へ送られます。Atlasの記録の対象外です。
- **自動で出るリクエストは1つです。** 新しいバージョンがあるかを見るため、ontologyatlas.comの公開ファイルを読みます。ファイル、フォルダ名、アカウントは含まれず、設定 › 情報でオフにできます。
- **自動プルをオンにしたリポジトリでは、** Atlasが10分ごとに、新しいコミットがあるかをGitリモートに尋ねます。オンにするまでは動きません。
- **それ以外は、あなたが押すか、あなたのエージェントが行うときだけ出ます。** ダウンロード、Gitのプッシュとプル、自分のAPIキーで呼ぶモデル、追加したコネクタです。使用量かメニューバーのパネルを開くと、Codexがプランの使用量をOpenAIに尋ねます。モデルの呼び出しは `.ontology-atlas/llm-audit.jsonl` に記録されます。

[データ、プライバシー、安全](docs/guide/trust.md) · [セキュリティ](SECURITY.md)

## 制限

- **報告はエージェント自身の言葉です。** 見落としに気づかないエージェントは、それを報告できません。大事な変更は、変わった行を自分で読んでください。
- **エージェントは、あなたの設定が許す範囲で書き込みます。** チャットで書き込む前に確認するには、設定で**書き込みのたびに確認**をオンにします。作業チケットと、すでに許可したコマンドは尋ねません。元に戻す操作の対象は、開いたフォルダで変えたMarkdownファイルと、編集ツールで直したほかのファイルのほとんどです。コマンドだけで変わったほかの種類のファイルは残ります。[エージェント](docs/features/agents.md)
- **仕事を終えても、フォルダとブランチは残ります。** **作業を削除**を押すと、何が消えるかを先に示してから両方を消します。そのあと10秒間は**元に戻す**が出ます。Windowsでは自分で削除します。
- **Gitのプルは、リポジトリのどのファイルでも変えることがあります。** 開いたフォルダだけではありません。[Git](docs/features/git.md)
- **フォルダを開けるのは、インストールしたアプリだけです。** Webサイトでは開けません。

## 現在の状況

Atlasはまだ初期段階で、よく変わります。マップがあるとエージェントの答えが良くなることは、まだ示せていません。私たちのベンチマークでは良くならず、遅くなりました（[訂正記録](docs/benchmark/README.md#current-measurement-status)）。12件の作業での試験でも、マップは直すファイルを見つける助けにならず、費用は増えました（[測定したこと](docs/specs/2026-12-24-after-the-feature-review.md#what-was-measured)）。マップを作る費用と失敗した所は[構築の測定結果](docs/benchmark/CONSTRUCTION.md)にあります。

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

Moru は Atlas のピクセルアザラシのキャラクターで、コンパスはアプリのシンボルです。[76 のモーション、16 のポーズと原本](assets/brand/moru/README.md)を同梱しており、そこにアプリで Moru が登場する場所と、描いたモーションのすべてがあります。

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
