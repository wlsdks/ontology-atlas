[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>“做完了。”智能体说。“没做的事在这里。”</strong></p>

<p align="center">
  Ontology Atlas 是为交给 AI 智能体的工作而做的桌面应用。<br />
  写下要做的事，Atlas 就会单独建一个分支和文件夹，启动 Claude Code。它停下后，由它自己写的报告会显示在改动的文件上方：什么没有做，什么没检查，又替你决定了什么。
</p>

<p align="center">
  <a href="https://ontologyatlas.com/zh/download/"><strong>下载</strong></a> ·
  <a href="https://ontologyatlas.com/zh/guide/">指南</a> ·
  <a href="https://ontologyatlas.com/zh/changelog/">更新记录</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![以网店代码为例打开的 Atlas 工作页面。左侧有一个已结束的任务和三个仍在进行的任务；中间是 Claude Code 的终端，显示它改动的行和测试结果；右侧是它的报告：一件没有做，一件未检查，下方是改动的两个文件](public/gateway/overview/wide-report.en.webp)

<p align="center"><sub>示例用的是一家网店的代码。报告由智能体书写；Atlas 只请它写并显示出来，不检查对错。</sub></p>

## 快速开始

1. **安装**：从[下载页](https://ontologyatlas.com/zh/download/)获取应用。你需要已登录的 [Claude Code](https://code.claude.com/docs/en/overview) 和一个 Git 仓库。
2. **打开仓库**：点击**浏览**并选择它。没有地图也可以；如果询问是否创建 `atlas` 文件夹，请点击**按原样打开**。
3. **打开工作，写下要做的事，点击开始。** Atlas 会在仓库旁建好分支和文件夹，并在那里启动 Claude Code。你正打开的文件保持不变。
4. **看结果**：智能体的报告先列出没有做的事，改动的文件在报告下方。点击文件可以看到改动的行。

交任务和对话可在 macOS、Linux 和 Windows 上使用。在 Windows 上，两者都还没用真实的智能体试过，目前只用代替它的程序做过自动测试；见[各系统可用的功能](#各系统可用的功能)。

这类工具常被称为智能体开发环境（ADE）。Atlas 把任务交给 Claude Code，也可交给 GitHub Copilot、OpenCode 和 Antigravity；后三者只显示改动的文件和它们自己报告的状态，没有检查记录和报告。Codex 可在对话中使用，你安装的其他智能体可以在工作页面的终端里启动。任何智能体都能通过 MCP 连接地图。

## 你可以做什么

### 同时交出几个任务，看清哪个在等你

![一个在等回答的任务：终端上方是它想运行的命令，旁边有仅允许一次、拒绝，以及填写该怎么做的输入框](public/gateway/overview/wide-asks.en.webp)

- **工作**为每个任务单独建分支和文件夹，并列出每个智能体现在在做什么。需要你的任务会变成琥珀色，连同它想运行的命令移到最上面；你可以仅允许一次、拒绝，或写下该怎么做。改动的文件归在地图上所属的部分或文件夹之下，如果另一个任务也改了同一部分，会告诉你。旁边还有终端，以及列出所有工作树的工作树状况。[工作](docs/features/work-status.md)
- **工单**保存每个智能体打算做的事，并列出它改了什么、检查了什么、留下了什么。工单由智能体书写，进展到哪一步则由 Git 得出。[工单](docs/features/tickets.md)
- **菜单栏**（Mac）在 Atlas 窗口关闭时，也会显示是否有 Claude Code 会话在等你。任务询问能否运行命令时，可以直接在那里回答。面板还会显示 Mac 的使用情况，以及 Claude Code 和 Codex 的套餐用了多少。[菜单栏](docs/features/menu-bar.md)
- **等你决定**汇集所开文件夹里只有你能决定的事：停下的智能体和文档里未答的问题。在问题下写答案，智能体会记录下来。[等你决定](docs/features/for-you.md)
- **多个项目**可以一起打开：选择装着这些项目的文件夹，一个页面就会列出每个项目，以及哪个在等你。[所有项目](docs/features/all-projects.md)
- **这台电脑**（Mac）显示哪个会话或程序在占用处理器、内存和端口，并清理已合并的工作树和构建缓存。[这台电脑](docs/features/this-computer.md)
- **Atlas Hand**（Mac）让智能体使用你选定的 Mac 应用，需要先在 macOS 中允许。[Atlas Hand](docs/features/atlas-hand.md)

### 接受之前先检查

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/review.webp" alt="审阅：询问某一部分的说明是否仍然成立，附上它引用的代码行和两个答案" /><br /><b>审阅</b> — 代码改动后，一次只问一个部分：它的说明现在还对吗？并显示文档所引用的行，改动前和改动后。</td>
<td width="50%"><img src="public/gateway/git.en.webp" alt="Git：未提交的文件和提交栏，以及所选文件改动的行" /><br /><b>Git</b> — 整个仓库里每一行改动。选择文件，提交、拉取、推送。没有地图也能用。</td>
</tr>
</table>

审阅里还有**未验证**，即文档标明没有检查过的行，以及**已合并的变更**，即你上次查看之后合入的内容。[审阅](docs/features/change-briefing.md) · [Git](docs/features/git.md)

### 把代码的用途留在地图上

请智能体建一次地图，它会为产品的每个部分写一个 Markdown 文件：这部分是做什么的，不负责什么，由哪些代码实现，依赖什么，还有什么没人知道。文件就在你的仓库里，可以像代码一样用 Git 审阅。

![本仓库的地图，选中了一项能力：线条连到它依赖的和使用它的部分，面板逐一列出名称](docs/assets/readme/topology-overview.png)

- **地图**：选中一个部分，就能看到它依赖什么、谁在使用它。线条是有人写下的关系，不是运行时会发生什么的证据。[地图](docs/features/map/README.md)
- 地图旁的**对话**运行你电脑上的 Claude Code 或 Codex，沿用你的设置和登录。它在文件夹里改了什么都会列出，并可撤销。[对话](docs/features/map/agent-panel.md)
- **Wiki** 用写下现有代码行的提交留下的话，说明代码的每个部分为什么是现在这样，不需要任何人另外撰写。它也把你放入的文档整理成逐行标明出处的页面。[Wiki](docs/features/library/reasons-in-the-code.md)
- **Harness** 显示智能体在仓库里读什么，行动前被什么拦下，结果由什么检查；在 macOS 和 Linux 上还会告诉你哪些分支会冲突。[Harness](docs/features/harness.md)
- **自动化**按计划检查地图和 Wiki，并告诉你发现了什么。在**设置** › **本体文件夹** › **自动化**中打开。[自动化](docs/features/automations.md)
- **智能体设置**列出你电脑上的编码智能体，通过 MCP 连接它们，并显示每个 Claude 账号的套餐用量。[智能体设置](docs/features/agents.md)
- **我的星座**显示过去一年里你与智能体一起工作的日子，以及你比自己最初的记录进步了多少。[我的星座](docs/features/my-constellation.md)

它和代码图谱、Wiki、Obsidian 或 `CLAUDE.md` 有什么不同？[Atlas 对比](docs/guide/atlas-compared.md)也写明了哪些情况下它们更合适。

### 在客户的组织里工作（FDE）

给前线部署工程师，以及任何进驻客户组织工作的人。这种文件夹里没有代码。

- **教 AI 做事**：用一句话说出一项工作，比如写报价单。Claude 用编出来的例子先试，再问它不知道的事。教会的工作可以在同一页面或别的 AI 里使用。[教 AI 做事](docs/features/teach-ai.md)
- **组织**：放入你的笔记和客户的文档，智能体会写成记录，保留它是写下的、说过的还是看到的，由谁、何时、用什么话说的。哪种说法算数，由你决定。[组织](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="今天：最先要查看的事及其原因、日期线上的承诺，以及要问的问题" /><br /><b>今天</b> — 先查看什么，哪些承诺到期，该问谁什么。</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="地图：部门、席位、系统、决定和承诺以线相连，不一致的说法和逾期的承诺有标记" /><br /><b>地图</b> — 谁决定、执行、承诺什么，哪里说法不一，哪里还没人知道。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="流程：按经手人画出的一项工作，实线是看到的，虚线是写在文档里的" /><br /><b>流程</b> — 一项工作实际经过谁的手、怎样运转，每一步是亲眼所见还是只写在纸上。</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="组织：显示谁决定、谁负责、谁执行的组织图，以及无人负责的决定" /><br /><b>组织</b> — 谁在哪个席位、负责什么，以及每次会议前的准备简报。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="指标：各目标的数字、与目标线一同画出的一项指标，以及比较不能确定的原因" /><br /><b>指标</b> — 每个目标的数字是否变化，以及这种比较有多可信。</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="交付物：把文档所写与实际做法并列并附出处的报告" /><br /><b>交付物</b> — 智能体起草的报告、每周更新和工作范围，每行都与文件夹核对。</td>
</tr>
</table>

## 各系统可用的功能

| | macOS（Apple Silicon） | Linux（x64） | Windows（x64，测试版） |
|---|---|---|---|
| 需要 | macOS 14 或更高版本，M1 或更新芯片 | glibc 2.35 或更高版本（Ubuntu 22.04、Debian 12、Fedora） | Windows 10 或更高版本 |
| 把任务交给 Claude Code | 可以 | 可以 | 可以（还没用真实的 Claude Code 试过） |
| 与 Claude Code、Codex 对话 | 可以 | 可以 | 可以（还没用真实的智能体试过） |
| 菜单栏状态、在 Atlas 之外等待的 Claude Code 会话 | 可以 | 不可以 | 不可以 |
| 地图、Wiki、工单、Git，以及通过 MCP 连接的智能体 | 可以 | 可以 | 可以 |
| 审阅和地图读取已连接的代码文件夹 | 可以 | 可以 | 不可以 |
| 多个 Claude 账户、套餐用量、规则版本 | 可以 | 可以 | 不可以 |
| 这台电脑、Atlas Hand | 可以 | 不可以 | 不可以 |
| 签名 | Apple 签名并公证 | 校验和与更新签名 | 尚未签名：SmartScreen 可能会警告，公司电脑或智能应用控制可能会阻止 |
| 自动更新 | 可以 | AppImage 可以；`.deb` 和 `.rpm` 显示一条命令 | 不可以 |

[下载页](https://ontologyatlas.com/zh/download/)逐项列出了差别。在 Mac 上，Atlas 会加入登录项，可以在 设置 › 通用 中关闭。AppImage 还需要 libfuse2（Ubuntu 24.04 上为 libfuse2t64），并且不会添加菜单项。没有 Intel Mac 和 Arm Linux 版应用：可以[从源码运行 MCP 服务器](mcp/README.md#1-register-with-an-agent)来连接编码智能体。[发布页](https://github.com/wlsdks/ontology-atlas/releases)列出了每个文件和校验和；标有 **Pre-release** 的是测试版，应用不会主动推荐。

## 工作原理

```text
your-repo/
├── src/
└── atlas/                 ← 与代码一起克隆、建分支、评审
    ├── project.md
    ├── domains/  capabilities/  elements/
    ├── sources/           按收到时的原样保存的文档
    └── wiki/              据这些文档撰写的页面，每条事实都有出处
```

FDE 文件夹把记录放在 `organization/`，原件放在 `sources/`，草稿放在 `deliverables/`，同样都是普通的 Markdown。

frontmatter 中带有 `kind:` 的 Markdown 文件就是一个概念。概念分为 **项目**、**领域**（长期承担的职责）、**能力**（系统能做的事）、**要素**（两个及以上能力共用的部件）和 **文档**（成文的说明）。它的 `uid` 永不改变，`slug` 是它当前的地址，`path` 指向它所描述的代码。下面这个文件节选自本仓库自己的地图 [`docs/ontology/`](docs/ontology/capabilities/vault-graph-query.md)：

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

地图、文档、Wiki 和 Git 界面读取的都是这些文件，智能体读取的也是同一批文件。智能体最常问的问题由这些 MCP 工具回答：

| 任务前后智能体会问 | 工具 |
|---|---|
| 这部分是做什么的，不负责什么？ | `get_concepts` |
| 改名或删除之前，有哪些地方指向它？ | `find_backlinks` |
| 这两个概念是怎么连起来的？ | `query_ontology` 的 `path` |
| 这次改动可能影响什么？ | `query_ontology` 的 `impact` |
| 这件事写在哪里？ | `list_concepts({ mentions })` |
| 记录刚刚新建或修改的内容 | `add_concepts`、`add_relations`、`patch_concept` |
| 文件夹是否仍然一致？ | `validate_vault` |

以只读方式注册服务器时，只会提供读取类工具（[MCP 参考](mcp/README.md#read-only-registration-oatlas_read_only)）。

你的智能体通过两种方式接触这个文件夹：

- **MCP：** 智能体会启动 Atlas MCP 服务器，由它直接读写磁盘上的文件夹，应用关闭时也能工作。[连接智能体](docs/guide/connect-agent.md) · [MCP 参考](mcp/README.md)
- **对话：** Claude Code 和 Codex 也可以在应用自带的对话中工作，沿用你在该程序中的设置和登录；文件夹里改动的内容会列出，并可撤销。[智能体](docs/features/agents.md)

## 留在你电脑上的，和会发出去的

- **Atlas 没有服务器、账号，也没有遥测。** 地图是你所选文件夹里的 Markdown，Atlas 不会上传。
- **智能体与它自己的服务方通信。** Claude Code 或 Codex 读到的内容，以及你写给它的话，都会像在终端里一样发送过去。Atlas 的日志不涵盖这些。
- **只有一个请求会自动发出：** 应用读取 ontologyatlas.com 上的一个公开文件，查看是否有新版本。其中不含文件、文件夹名或账号，可在 设置 › 关于 中关闭。
- **为某个仓库开启自动拉取后，** Atlas 每十分钟会向你的 Git 远程仓库询问有没有新提交。开启之前不会发生。
- **其他的都要等你点击，或由你的智能体发起：** 下载、Git 推送和拉取、用你自己 API 密钥调用的模型、你添加的连接器。打开用量或菜单栏面板时，Codex 会向 OpenAI 询问你的套餐用了多少。对模型的调用会写入 `.ontology-atlas/llm-audit.jsonl`。

[数据、隐私与安全](docs/guide/trust.md) · [安全](SECURITY.md)

## 局限

- **报告是智能体自己的说法。** 没有察觉遗漏的智能体，也就报告不出来。重要的改动，请亲自读改动的行。
- **智能体在你的设置允许的范围内写入。** 想在对话中写入前被询问，请在设置中开启**每次写入前询问**；工作工单和你已允许的命令不会询问。撤销可以还原它在所开文件夹里改动的 Markdown 文件，以及用编辑工具写入的大多数其他文件；只由命令改动的其他类型文件会保留。[智能体设置](docs/features/agents.md)
- **任务结束后，文件夹和分支会留下。** **删除任务**会先列出要删的内容，再把两者都删掉，之后十秒内可以**放回**。在 Windows 上需要你自己删除。
- **Git 的拉取可能更改仓库中任何位置的文件，** 不只是所开的文件夹。[Git](docs/features/git.md)
- **只有已安装的应用能打开文件夹。** 网站不能打开。

## 当前状态

Atlas 还处在早期，变化频繁。我们还没能证明有了地图，智能体就会答得更好：在我们的基准测试中没有变好，而且更慢（[更正说明](docs/benchmark/README.md#current-measurement-status)）。在 12 个任务的试验中，地图没有帮助智能体找到要改的文件，成本还更高（[测量内容](docs/specs/2026-12-24-after-the-feature-review.md#what-was-measured)）。建地图的成本和失败之处见[构建测量](docs/benchmark/CONSTRUCTION.md)。

## 文档

[认识 Atlas](docs/guide/what-is-atlas.md) · [Atlas 对比](docs/guide/atlas-compared.md) · [最初五分钟](docs/guide/first-five-minutes.md) · [从代码构建第一张地图](docs/guide/from-your-repo.md) · [绘制客户组织的地图（FDE）](docs/guide/organization-folder.md) · [什么会成为概念](docs/guide/what-becomes-a-node.md) · [关系](docs/guide/relations.md) · [规范](docs/ONTOLOGY-ATLAS-SPEC.md) · [功能](docs/FEATURES.md) · [架构](docs/ARCHITECTURE.md)

## 参与贡献

请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，外部的 pull request 请从 fork 提交。[AGENTS.md](AGENTS.md) 是人和智能体共同遵守的约定。

```bash
pnpm install
pnpm desktop:dev
pnpm checks:changed -- --run
```

`pnpm desktop:dev` 会运行应用，需要 Rust 工具链（[桌面应用](docs/DESKTOP-MACOS.md)）。`pnpm dev` 在浏览器中只提供网站的页面，所有应用地址都会显示一个说明 Atlas 运行在已安装应用中的页面。

如何选择检查、推送前检查与 CI、合并、各通道的时间预算以及全部仓库命令，见[开发检查](docs/DEVELOPMENT-CHECKS.md)。

安装时会拒绝信任凭据少于同一包早先版本的发布版本，以及从 Git 或 URL 获取的依赖；安装设置，以及如何引入紧急安全修复，见 [SECURITY.md](SECURITY.md#dependency-installs)。

## Moru

Moru 是 Atlas 的像素海豹角色，指南针是应用的标志。仓库内包含[76 个动作、16 个姿态和原始素材](assets/brand/moru/README.md)，那里介绍了 Moru 在应用中出现的位置，并列出全部手绘动作。

<p>
<img src="assets/brand/moru/animated/gif/authored/moru-wave.gif" width="128" height="128" alt="打招呼的Moru" />
<img src="assets/brand/moru/animated/gif/authored/moru-source-read.gif" width="128" height="128" alt="阅读资料的Moru" />
<img src="assets/brand/moru/animated/gif/authored/moru-laptop-code.gif" width="128" height="128" alt="用笔记本电脑编程的Moru" />
<img src="assets/brand/moru/animated/gif/authored/moru-nose-balance.gif" width="128" height="128" alt="平衡星星的Moru" />
<img src="assets/brand/moru/animated/gif/authored/moru-heart-gift.gif" width="128" height="128" alt="赠送爱心的Moru" />
<img src="assets/brand/moru/animated/gif/authored/moru-dance.gif" width="128" height="128" alt="跳舞的 Moru" />
<img src="assets/brand/moru/animated/gif/authored/moru-pup-peek.gif" width="128" height="128" alt="与小Moru玩耍" />
</p>

## 许可证

[MIT](LICENSE)。第三方声明见 [NOTICE.md](NOTICE.md)，许可证全文见 [public/third-party-licenses.txt](public/third-party-licenses.txt)。像素吉祥物及其素材来源见[品牌](docs/design/brand.md)。
