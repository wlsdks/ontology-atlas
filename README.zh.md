[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>活是智能体干的。哪里变了、哪些该由你决定，在地图上看。</strong></p>

<p align="center">
  Ontology Atlas 是为交给 AI 智能体的工作而做的桌面应用。<br />
  你和智能体一起，把你的代码，或你驻场客户公司时那家公司的团队与系统，整理成你电脑上一个文件夹里的 Markdown 地图。每条依赖关系都可以写明它为什么存在。
</p>

<p align="center">
  <a href="https://ontologyatlas.com/zh/download/"><strong>下载</strong></a> ·
  <a href="https://ontologyatlas.com/zh/guide/">指南</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![Atlas 地图的 9 秒循环：选中 Vault validation 能力后，通向它所依赖的和使用它的概念的连线亮起，面板打开并列出它们的名字](docs/assets/readme/map-select.gif)

## 为什么需要 Atlas

如今编码智能体改动代码的速度，已经超过团队在脑中维持全貌的速度。Atlas 把这份全貌放在代码旁边：每个部分是做什么的、由哪些文件实现、什么依赖什么，以及还有什么没人知道。你的智能体在任务前读取它，在任务后提议更新；每一处变更都以 Markdown diff 的形式交给你，你可以保留、修改或拒绝。

- **智能体带着上下文开工。** Claude Code、Codex、Cursor 和 Antigravity 通过 MCP 读取任务涉及的概念、代码路径、依赖关系和待解决的问题。
- **记录归你所有。** `atlas/` 文件夹里每个概念一个 Markdown 文件，像代码一样用 Git® 做版本管理和评审。
- **什么是真的由你决定。** 智能体做的每处修改都是一份 Markdown diff，你可以保留、修正或撤销；在应用内的对话中，智能体按你的设置询问，它在文件夹中改动的 Markdown 文件，以及用编辑工具修改的大多数其他文件，都可用撤销恢复。
- **不知道的，就说不知道。** 地图上的连线只是声明过的关系，并不能证明运行时的影响；缺少证据时显示为未知，而不是安全。

它和代码图谱、Wiki、Obsidian、`CLAUDE.md` 有什么不同？见 [Atlas 对比](https://ontologyatlas.com/zh/guide/atlas-compared/)，其中也写明了哪些场景更适合用那些工具。

## 快速开始

1. **安装**：从[下载页面](https://ontologyatlas.com/zh/download/)获取应用。
2. **打开文件夹**：Atlas 会原地读取其中的 Markdown，或在你的仓库中新建 `atlas/` 文件夹，并且在写入任何内容之前先显示路径。
3. **连接智能体**：在 **智能体设置** 的 **MCP 连接** 标签页中，点击你所用工具的 **连接**，重启智能体，然后问问它你的下一个任务。

macOS（Apple Silicon）版已签名并通过公证，应用内置 MCP 服务器。Linux x64 版提供 `.deb`、`.rpm` 和 AppImage，适用于 glibc 2.35 及以上（Ubuntu 22.04、Debian 12、Fedora）。Windows x64 是未签名的测试版。Intel Mac 和 Arm Linux 没有对应的应用：请在[源码克隆](mcp/README.md#1-register-with-an-agent)中运行 MCP 服务器来连接编码智能体。[Releases](https://github.com/wlsdks/ontology-atlas/releases) 列出了每个版本的文件和校验和。在 GitHub 上标为 **Pre-release** 的版本是测试版：Mac 和 Linux 应用只会更新到正式版本，所以只有手动安装的人才会用到测试版。Windows 测试版不会自行更新。

## 界面一览

Atlas 有两种文件夹：你的代码地图 **代码**，和客户组织的地图 **FDE**。显示哪些界面由文件夹里的文件决定。

### 代码：你的代码地图

提交智能体的工作后，如果某个功能的文档所写的文件在此之后有改动，地图会标出这个功能。

![本仓库自身本体的 Atlas 地图，选中了 Vault validation 能力：发光的连线连到它依赖的概念和使用它的 MCP tool server，右侧面板列出它依赖的 4 个和使用它的 1 个](docs/assets/readme/topology-overview.png)

**地图** — 选中一个概念，通向它所依赖的和使用它的概念的连线就会亮起，面板逐一列出名字。平面和神经是同一组概念的两种视图。[地图](docs/features/map/README.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/neural.png" alt="地图的神经视图：把本体画成立体，选中一个能力后，面板列出它依赖什么、谁在使用它" /><br /><b>地图 · 神经</b> — 把同样的概念画成可以转动的立体；选中一个，就能看到它依赖什么、被什么使用。</td>
<td width="50%"><img src="public/gateway/projects.en.webp" alt="领域：每个领域是一个方块，里面是它的能力和要素，右侧是需要检查的文档和最近 7 天的变化" /><br /><b>领域</b> — 项目的每个领域里有什么，哪些文档写完之后代码又变了，以及这一周改了什么。</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/library.en.webp" alt="Wiki：左侧是资料、记录和文档，中间是查找框，下方是最近写的 Wiki 页面" /><br /><b>Wiki</b> — 文档放进去，带出处的 Wiki 页面出来；先找到段落，再到来源中核对。</td>
<td width="50%"><img src="public/gateway/harness.en.webp" alt="Harness：智能体在这个仓库里读取的文件及其大小，列表旁打开着一个技能文件" /><br /><b>Harness</b> — 智能体在这个仓库里读什么、执行前被什么拦住、结束后被什么检查。</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/changes.en.webp" alt="合并记录：一天内合并的变更数量、它们涉及的地图概念，以及没有任何概念记录的变更" /><br /><b>合并记录</b> — 一段时间内合并了什么、涉及地图上的哪些概念，再进入背后的提交和文件。</td>
<td width="50%"><img src="public/gateway/git.en.webp" alt="Git：左侧是提交框、四个中勾选了三个的未提交文件和提交历史，右侧是概念文档、代码和测试中更改的行" /><br /><b>Git</b> — 逐行阅读整个仓库的更改，选择文件并提交。旁边的标签页按概念查看同一份历史。</td>
</tr>
</table>

代码文件夹里还有这些功能：

- **审阅** 的未验证标签页汇集概念文档中记录的未解问题；代码能回答的由智能体解决，其余的等你回答。[未验证](docs/features/unknowns.md)
- **智能体设置** 用来通过 MCP 连接编码智能体、在应用内对话，并设置要用的模型。[智能体设置](docs/features/agents.md)
- **补上地图上还没有的代码功能** 开始后，会接连向智能体发出请求，直到在代码中找到的功能都上了地图，或者你让它停下。
- **自动化** 按计划运行检查，并显示每次运行发现了什么；从 **设置** › **本体文件夹** › **自动化** 打开。[自动化](docs/features/automations.md)
- **Harness** 里的 **改进** 根据你的 Claude Code 会话情况最多提出三条笔记，**冲突** 指出各工作树中会相互冲突的分支。两者都在 macOS 上运行。[Harness](docs/features/harness.md)
- **语义搜索** 能在 Wiki 中找到换了说法或用另一种语言写的段落，使用你电脑上的模型，设置之前是关闭的。[Wiki](docs/features/library/workspace.md)
- **工作** 让你把任务交给 Claude Code，每个任务都有自己的文件夹和分支（仅限 macOS 和 Linux）；它还显示哪个智能体在等你、每个智能体正在哪些文件里做什么、什么让这台电脑忙碌，以及还有什么没有合并。依次按 `g` 和 `w` 打开。[工作](docs/features/work-status.md)
- **等你决定** 把只有你能决定的事集中在一处：因权限而停下的智能体、等待回复的 Claude Code 会话、尚未作出的决定；每一行都会打开作出该决定的界面。按 `g` 再按 `y`。[等你决定](docs/features/for-you.md)

### FDE：客户组织的地图

写给前线部署工程师，以及任何在客户组织内部工作的人。组织文件夹里没有代码。放入你的笔记和客户交来的文档，编码智能体会读取它们并写下记录，每条都保留它是写下的、听到的还是看到的，何时，以及原话。采信哪种说法由你裁定。在 **新建** 中选择 **FDE** 即可开始。智能体读取的内容会发送给该智能体的服务商。这里也有智能体、自动化和 Git。图片中是示例文件夹。[组织](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="今天：最先要查看的事及其原因、日期线上的承诺，以及要问的问题" /><br /><b>今天</b> — 每天早上先查看什么，哪些承诺到期，该问谁什么。</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="地图：部门、席位、系统、决定和承诺以线相连，不一致的说法和逾期的承诺有标记" /><br /><b>地图</b> — 谁决定、执行、承诺什么，哪里说法不一，哪里还没人知道。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="流程：按经手人画出的一项工作，实线是看到的，虚线是写在文档里的" /><br /><b>流程</b> — 一项工作实际经过谁的手、怎样运转，每一步是亲眼所见还是只写在纸上。</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="组织：显示谁决定、谁负责、谁执行的组织图，以及无人负责的决定" /><br /><b>组织</b> — 谁在哪个席位、负责什么，以及每次会议前的准备。</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="指标：各目标的数字、与目标线一同画出的一项指标，以及比较不能确定的原因" /><br /><b>指标</b> — 每个目标的数字是否变化，以及这种比较有多可信。</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="交付物：把文档所写与实际做法并列并附出处的报告" /><br /><b>交付物</b> — 智能体起草的报告、每周更新和工作范围，每行都与文件夹核对。</td>
</tr>
</table>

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

frontmatter 中带有 `kind:` 的 Markdown 文件就是一个概念。概念分为 **项目**、**领域**（长期承担的职责）、**能力**（系统能做的事）和 **要素**（两个及以上能力共用的部件）。它的 `uid` 永不改变，`slug` 是它当前的地址，`path` 指向它所描述的代码。下面这个文件节选自本仓库自己的地图 [`docs/ontology/`](docs/ontology/capabilities/vault-graph-query.md)：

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

- 没有账号、没有 Atlas 服务器、没有遥测。你的地图以普通 Markdown 的形式留在你选择的文件夹里：Atlas 经你确认后在项目内创建的 `atlas/` 文件夹、`~/Ontology Atlas` 下的新文件夹，或你自己选的任意文件夹。
- 使用你的 API key 或本地模型调用模型的功能需要主动开启，每次调用的目的地都会记录在 `.ontology-atlas/llm-audit.jsonl` 中。
- 已连接的编码智能体可能会把你的提示词和它读取的内容发送给它自己的提供方，Atlas 的日志不涵盖这些传输。
- 为了查看是否有新版本，应用会读取 ontologyatlas.com 上的一个公开文件。该请求不包含任何文件、文件夹名或账号，可在 设置 › 关于 中关闭。

[关于信任](docs/guide/trust.md) · [安全](SECURITY.md)

## 局限

- **在应用内的对话中，智能体在你的设置允许的范围内写入，它在文件夹中改动的 Markdown 文件，以及用编辑工具修改的大多数其他文件，都可以撤销。** Claude Code 和 Codex 按你在各自程序中的设置询问；使用 API 密钥或本地模型的智能体会直接写入文件夹中的 Markdown，不再询问。用 Atlas 的地图工具删除或合并概念时始终会询问。在设置中开启**每次写入前询问**后，每次写入都会询问，但你的设置或项目设置已允许该智能体运行的命令除外。通过 MCP 连接的智能体按其自身工具的权限规则写入。[智能体](docs/features/agents.md)
- **Atlas 只能在已安装的应用中使用。** 应用提供 Apple Silicon Mac 版、Linux x64 版和测试版的 Windows x64 版。浏览器无法打开文件夹，网站也不绘制地图。[下载](docs/features/download.md)
- **合并记录只读取公开的 GitHub 拉取请求，** 需要你明确操作，列表可能不完整；不会读取私有拉取请求。[变更简报](docs/features/change-briefing.md)
- **Git 的拉取可能更改仓库中任何位置的文件，** 而不只是已打开的文件夹。[Git](docs/features/git.md)

## 当前状态

Atlas 还处在早期。我们的基准测试尚未显示使用 Atlas 能得到更好的回答，而且使用 Atlas更慢（[更正说明](docs/benchmark/README.md#current-measurement-status)）。构建试验及其失败与局限见[构建测量](docs/benchmark/CONSTRUCTION.md)。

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

Moru 是 Atlas 的像素海豹角色，指南针是应用的标志。仓库内包含[73 个动作、16 个姿态和原始素材](assets/brand/moru/README.md)，那里介绍了 Moru 在应用中出现的位置，并列出全部手绘动作。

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
