[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>에이전트가 다 했대요. 빼놓은 일도 직접 적었어요.</strong></p>

<p align="center">
  Ontology Atlas는 AI 에이전트에게 맡긴 일을 위한 데스크톱 앱이에요.<br />
  할 일을 적으면 Atlas가 브랜치와 폴더를 따로 만들어 Claude Code를 시작해요. 멈추면 빼놓은 일, 확인 안 한 것, 알아서 정한 것을 에이전트가 직접 적은 보고가 바뀐 파일 위에 나와요.
</p>

<p align="center">
  <a href="https://ontologyatlas.com/ko/download/"><strong>받기</strong></a> ·
  <a href="https://ontologyatlas.com/ko/guide/">가이드</a> ·
  <a href="https://ontologyatlas.com/ko/changelog/">변경 내역</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![온라인 쇼핑몰 예시 코드로 연 Atlas의 작업 화면. 왼쪽에 끝난 일 하나와 아직 하는 일 셋이 있어요. 가운데는 Claude Code의 터미널로, 바꾼 줄과 테스트 결과가 보여요. 오른쪽은 그 보고예요. 빼놓은 일 하나, 확인 안 한 것 하나가 있고 그 아래 바뀐 파일 둘이 있어요](public/gateway/overview/wide-report.ko.webp)

<p align="center"><sub>온라인 쇼핑몰 코드로 만든 예시예요. 보고는 에이전트가 써요. Atlas는 보고를 부탁하고 보여 줄 뿐, 맞는지 검사하지 않아요.</sub></p>

## 빠른 시작

1. **설치**: [다운로드 페이지](https://ontologyatlas.com/ko/download/)에서 앱을 받으세요. 로그인된 [Claude Code](https://code.claude.com/docs/en/overview)와 Git 저장소가 필요해요.
2. **저장소 열기**: **찾아보기**를 누르고 저장소를 고르세요. 지도는 없어도 돼요. `atlas` 폴더를 만들지 물으면 **그대로 열기**를 누르세요.
3. **작업**을 열고, 할 일을 적고, **시작**을 누르세요. Atlas가 저장소 옆에 브랜치와 폴더를 만들고 거기서 Claude Code를 시작해요. 지금 열어 둔 파일은 그대로예요.
4. **결과 읽기**: 에이전트의 보고는 빼놓은 일부터 나와요. 바뀐 파일은 그 아래에 있어요. 파일을 누르면 바뀐 줄이 보여요.

일 맡기기와 대화는 macOS, Linux, Windows에서 돼요. Windows에서는 둘 다 실제 에이전트로 아직 시험하지 못했고, 에이전트를 흉내 낸 프로그램으로 자동 시험만 했어요. [어디서 무엇이 되나](#어디서-무엇이-되나)에 정리했어요.

이런 도구를 흔히 에이전트 개발 환경(ADE)이라고 불러요. Atlas는 Claude Code에 일을 맡기고, GitHub Copilot, OpenCode, Antigravity에도 맡겨요. 이 셋은 바뀐 파일과 스스로 알려 주는 상태까지만 보이고 검사 기록과 보고는 없어요. Codex는 대화에서 쓰고, 설치해 둔 다른 에이전트는 작업 화면의 터미널에서 시작할 수 있어요. 지도에는 어느 에이전트든 MCP로 연결돼요.

## 할 수 있는 일

### 여러 일을 맡기고, 어느 일이 기다리는지 보기

![답을 기다리는 일. 터미널 위에 실행하려는 명령이 있고, 이번만 허용, 거절, 대신 할 일을 적는 칸이 있어요](public/gateway/overview/wide-asks.ko.webp)

- **작업**은 일마다 브랜치와 폴더를 따로 만들고, 에이전트가 지금 무엇을 하는지 한 목록에 보여 줘요. 내 답이 필요한 일은 주황색으로 바뀌어 실행하려는 명령과 함께 맨 위로 올라와요. 이번만 허용하거나, 거절하거나, 대신 할 일을 적으면 돼요. 바뀐 파일은 지도에서 그 파일이 속한 부분이나 폴더 아래에 모이고, 다른 일도 같은 부분을 바꿨으면 알려 줘요. 터미널과 모든 워크트리를 한눈에 보는 워크트리 현황도 옆에 있어요. [작업](docs/features/work-status.md)
- **티켓**에는 에이전트마다 하려던 일이, 바꾼 것·확인한 것·남긴 것과 나란히 남아요. 티켓은 에이전트가 쓰고, 어디까지 왔는지는 Git을 보고 정해요. [티켓](docs/features/tickets.md)
- **메뉴 막대**(Mac)에서는 Atlas 창을 닫아도 기다리는 Claude Code 세션이 있는지 보여요. 맡긴 일이 명령을 실행해도 되는지 물으면 거기서 답할 수 있어요. 패널에는 Mac이 무엇에 얼마나 쓰이는지와 Claude Code, Codex의 한도를 얼마나 썼는지도 나와요. [메뉴 막대](docs/features/menu-bar.md)
- **답할 것**은 연 폴더에서 나만 정할 수 있는 것을 모아요. 멈춘 에이전트와 문서에 남은 질문이 있어요. 질문 밑에 답을 쓰면 에이전트가 기록해요. [답할 것](docs/features/for-you.md)
- **여러 프로젝트**를 함께 열 수 있어요. 프로젝트들이 든 폴더를 고르면 한 화면에 프로젝트가 모두 나오고, 어느 것이 기다리는지 보여요. [모든 프로젝트](docs/features/all-projects.md)
- **이 컴퓨터**(Mac)는 어느 세션이나 프로그램이 CPU, 메모리, 포트를 쓰는지 보여 주고, 머지된 워크트리와 빌드 캐시를 비워요. [이 컴퓨터](docs/features/this-computer.md)
- **Atlas Hand**(Mac)를 켜면 내가 고른 Mac 앱을 에이전트가 대신 써요. macOS에서 먼저 허용해야 해요. [Atlas Hand](docs/features/atlas-hand.md)

### 받아들이기 전에 확인하기

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/review.ko.webp" alt="리뷰: 한 부분의 설명이 아직 맞는지 묻는 질문, 그 설명이 인용한 코드 줄, 두 가지 답" /><br /><b>리뷰</b> — 코드가 바뀐 뒤 한 번에 한 부분씩, 그 설명이 지금도 맞는지 물어요. 문서가 인용한 줄의 전과 후를 보여 줘요.</td>
<td width="50%"><img src="public/gateway/git.ko.webp" alt="Git: 커밋하지 않은 파일과 커밋 입력란, 고른 파일의 바뀐 줄" /><br /><b>Git</b> — 저장소 전체에서 바뀐 줄을 모두 보고, 파일을 골라 커밋하고 Pull·Push해요. 지도가 없어도 돼요.</td>
</tr>
</table>

리뷰에는 문서가 확인하지 않았다고 적어 둔 줄을 모은 **미검증**과, 지난번에 본 뒤로 들어온 변경을 모은 **머지된 변경**도 있어요. [리뷰](docs/features/change-briefing.md) · [Git](docs/features/git.md)

### 코드가 무엇을 위한 것인지 지도로 남기기

에이전트에게 지도를 한 번 만들어 달라고 하면, 제품의 부분마다 마크다운 파일을 하나씩 써요. 무엇을 위한 것인지, 무엇을 맡지 않는지, 어느 코드가 구현하는지, 무엇에 기대는지, 아직 아무도 모르는 것이 무엇인지가 담겨요. 파일은 내 저장소에 있으니 코드처럼 Git으로 리뷰하면 돼요.

![이 저장소의 지도에서 역량 하나를 고른 모습. 그 역량이 기대는 것과 그것을 쓰는 것으로 선이 이어지고, 패널이 하나하나 이름을 보여 줘요](docs/assets/readme/topology-overview.png)

- **지도**: 한 부분을 고르면 무엇에 기대고 무엇이 그것을 쓰는지 보여요. 선은 누군가 적어 둔 관계이지, 실행할 때 일어나는 일의 증거가 아니에요. [지도](docs/features/map/README.md)
- 지도 옆 **대화**는 내 컴퓨터의 Claude Code나 Codex를 내 설정과 로그인 그대로 실행해요. 폴더에서 바꾼 것은 되돌리기와 함께 나와요. [대화](docs/features/map/agent-panel.md)
- **위키**는 코드의 각 부분이 왜 지금 모습인지를, 지금 줄을 만든 커밋이 남긴 말로 보여 줘요. 아무도 따로 적지 않아요. 넣은 문서를, 줄마다 출처를 단 페이지로 만들기도 해요. [위키](docs/features/library/reasons-in-the-code.md)
- **하네스**는 에이전트가 이 저장소에서 무엇을 읽는지, 무엇이 행동 전에 막는지, 무엇이 결과를 검사하는지 보여 줘요. macOS와 Linux에서는 어느 브랜치끼리 부딪힐지도 알려 줘요. [하네스](docs/features/harness.md)
- **자동화**는 정한 시간에 지도와 위키를 점검하고 찾은 것을 알려 줘요. **설정** › **온톨로지 폴더** › **자동화**에서 열어요. [자동화](docs/features/automations.md)
- **에이전트**는 내 컴퓨터의 코딩 에이전트를 보여 주고 MCP로 연결해요. Claude 계정마다 요금제를 얼마나 썼는지도 보여요. [에이전트](docs/features/agents.md)
- **내 별자리**는 지난 한 해 에이전트와 일한 날과, 내 첫 기록보다 얼마나 나아갔는지를 보여 줘요. [내 별자리](docs/features/my-constellation.md)

코드 그래프, 위키, Obsidian, `CLAUDE.md`와는 무엇이 다를까요? [Atlas 비교](docs/guide/atlas-compared.md)에 그쪽 도구가 더 나은 경우까지 적어 뒀어요.

### 고객사 조직 안에서 일하기 (FDE)

포워드 디플로이드 엔지니어처럼 고객사 조직에 들어가 일하는 사람을 위한 폴더예요. 이 폴더에는 코드가 없어요.

- **AI 가르치기**: 견적서 쓰기 같은 업무를 한 문장으로 적어요. Claude가 사례를 지어내 먼저 해 보고 모르는 것을 물어봐요. 가르친 업무는 같은 화면이나 다른 AI에서 써요. [AI 가르치기](docs/features/teach-ai.md)
- **조직**: 내 메모와 고객이 건넨 문서를 넣으면 에이전트가 기록을 써요. 적힌 것인지, 들은 것인지, 본 것인지, 누가 언제 어떤 말로 했는지가 남아요. 어느 설명이 맞는지는 내가 정해요. [조직](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="오늘: 먼저 챙길 일과 그 이유, 날짜 줄 위의 약속, 물어볼 질문" /><br /><b>오늘</b> — 먼저 챙길 것, 기한이 다가오는 약속, 누구에게 무엇을 물을지.</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="지도: 부서, 자리, 시스템, 결정, 약속이 선으로 이어지고 엇갈린 설명과 늦은 약속이 표시된 화면" /><br /><b>지도</b> — 누가 무엇을 정하고 하고 약속하는지, 설명이 어디서 어긋나고 무엇을 아직 모르는지.</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="흐름: 한 가지 일을 맡은 사람별로 그린 화면. 본 것은 실선, 문서에 있는 것은 점선" /><br /><b>흐름</b> — 일이 실제로 누구 손을 거쳐 어떻게 흘러가는지, 단계마다 직접 본 것인지 문서에만 있는 것인지.</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="조직: 누가 정하고 맡고 하는지 보여 주는 조직도와 아무도 맡지 않은 결정" /><br /><b>조직</b> — 누가 어느 자리에서 무엇을 맡는지, 그리고 회의마다 준비할 내용을 모은 브리핑.</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="지표: 목표별 숫자, 목표선과 함께 그린 지표 하나, 비교를 확신할 수 없는 이유" /><br /><b>지표</b> — 목표마다 숫자가 움직였는지, 그 비교를 얼마나 믿을 수 있는지.</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="산출물: 문서에 적힌 것과 실제를 나란히 놓고 출처를 단 보고서" /><br /><b>산출물</b> — 에이전트가 초안을 쓰는 보고서, 주간 보고, 작업 범위. 줄마다 폴더와 대조해요.</td>
</tr>
</table>

## 어디서 무엇이 되나

| | macOS (Apple Silicon) | Linux (x64) | Windows (x64, 베타) |
|---|---|---|---|
| 필요한 것 | macOS 14 이상, M1 이상 | glibc 2.35 이상(Ubuntu 22.04, Debian 12, Fedora) | Windows 10 이상 |
| Claude Code에게 일 맡기기 | 돼요 | 돼요 | 돼요. 실제 Claude Code로는 아직 시험 전 |
| Claude Code·Codex와 대화 | 돼요 | 돼요 | 돼요. 실제 에이전트로는 아직 시험 전 |
| 메뉴 막대의 상태, Atlas 밖에서 기다리는 Claude Code 세션 | 돼요 | 안 돼요 | 안 돼요 |
| 지도, 위키, 티켓, Git, MCP로 연결한 에이전트 | 돼요 | 돼요 | 돼요 |
| 리뷰와 지도에서 연결한 코드 폴더 읽기 | 돼요 | 돼요 | 안 돼요 |
| Claude 계정 여러 개, 구독 사용량, 규칙 버전 | 돼요 | 돼요 | 안 돼요 |
| 이 컴퓨터, Atlas Hand | 돼요 | 안 돼요 | 안 돼요 |
| 서명 | Apple 서명과 공증 | 체크섬과 업데이트 서명 | 아직 없어요. SmartScreen 경고가 뜨거나, 회사 PC나 스마트 앱 컨트롤에서 막힐 수 있어요 |
| 스스로 업데이트 | 돼요 | AppImage는 돼요. `.deb`와 `.rpm`은 명령 하나를 보여 줘요 | 안 돼요 |

기능마다 다른 점은 [다운로드 페이지](https://ontologyatlas.com/ko/download/)에서 비교할 수 있어요. Mac에서는 Atlas가 로그인 항목에 등록되고, 설정 › 일반에서 끌 수 있어요. AppImage에는 libfuse2(Ubuntu 24.04에서는 libfuse2t64)도 필요하고, 앱 메뉴에는 등록되지 않아요. Intel Mac과 Arm Linux용 앱은 없어요. [소스에서 MCP 서버를 실행](mcp/README.md#1-register-with-an-agent)해 코딩 에이전트를 연결하세요. [릴리스](https://github.com/wlsdks/ontology-atlas/releases)에 파일과 체크섬이 모두 있어요. **Pre-release** 표시가 붙은 릴리스는 베타이고, 앱이 먼저 권하지 않아요.

## 동작 방식

```text
your-repo/
├── src/
└── atlas/                 ← 코드와 함께 클론하고, 브랜치를 따고, 리뷰해요
    ├── project.md
    ├── domains/  capabilities/  elements/
    ├── sources/           받은 그대로 보관한 문서
    └── wiki/              그 문서로 쓴 페이지, 모든 사실에 출처 표시
```

FDE 폴더는 기록을 `organization/`에, 원본을 `sources/`에, 초안을 `deliverables/`에 둬요. 이것도 평범한 마크다운이에요.

frontmatter에 `kind:`가 있는 마크다운 파일 하나가 개념 하나예요. 개념은 **프로젝트**,
**도메인**(오래 유지되는 책임), **역량**(시스템이 하는 일), **요소**(둘 이상의 역량이 함께
쓰는 부품), **문서**(글로 쓴 설명) 중 하나예요. `uid`는 바뀌지 않고, `slug`는 지금의 주소이며, `path`는 그 개념이
설명하는 코드를 가리켜요. 아래는 이 저장소의 지도
[`docs/ontology/`](docs/ontology/capabilities/vault-graph-query.md)에 있는 파일을 줄인 거예요.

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

지도, 문서, 위키, Git 화면이 모두 이 파일을 읽고, 에이전트도 같은 파일을 읽어요.
에이전트가 가장 자주 묻는 질문에는 이 MCP 도구들이 답해요.

| 작업 전후에 에이전트가 묻는 것 | 도구 |
|---|---|
| 이 부분은 무엇을 위한 것이고, 무엇을 맡지 않나? | `get_concepts` |
| 이름을 바꾸거나 지우기 전에, 무엇이 이걸 가리키나? | `find_backlinks` |
| 이 두 개념은 어떻게 이어져 있나? | `query_ontology`의 `path` |
| 이 변경이 무엇에 영향을 줄 수 있나? | `query_ontology`의 `impact` |
| 이 내용은 어디에 적혀 있나? | `list_concepts({ mentions })` |
| 방금 만들거나 바꾼 것을 기록하기 | `add_concepts`, `add_relations`, `patch_concept` |
| 폴더가 아직 일관된가? | `validate_vault` |

서버를 읽기 전용으로 등록하면 읽는 도구만 보여요. 방법은
[MCP 레퍼런스](mcp/README.md#read-only-registration-oatlas_read_only)에 있어요.

에이전트가 폴더에 닿는 길은 둘이에요.

- **MCP:** 에이전트가 Atlas MCP 서버를 띄우고, 그 서버가 디스크의 폴더를 직접 읽고 써요. 앱이 꺼져 있어도 돼요. [에이전트 연결하기](docs/guide/connect-agent.md) · [MCP 레퍼런스](mcp/README.md)
- **대화:** Claude Code와 Codex는 앱 안 대화에서도 일해요. 그 프로그램의 내 설정과 로그인을 그대로 쓰고, 폴더에서 바뀐 것은 되돌리기와 함께 보여 줘요. [에이전트](docs/features/agents.md)

## 내 컴퓨터에 남는 것, 밖으로 나가는 것

- **Atlas에는 서버도, 계정도, 텔레메트리도 없어요.** 지도는 내가 고른 폴더의 마크다운이고, Atlas가 올리지 않아요.
- **에이전트는 자기 회사와 통신해요.** Claude Code나 Codex가 읽은 것과 내가 쓴 말은 터미널에서 쓸 때처럼 그 회사로 가요. Atlas의 기록에는 들어가지 않아요.
- **저절로 나가는 요청은 하나예요.** 새 버전이 있는지 보려고 ontologyatlas.com의 공개 파일을 읽어요. 파일, 폴더 이름, 계정은 담기지 않고, 설정 › 정보에서 끌 수 있어요.
- **자동 Pull을 켠 저장소에서는** Atlas가 10분마다 내 Git 원격에 새 커밋이 있는지 물어요. 켜기 전에는 꺼져 있어요.
- **나머지는 내가 누르거나 내 에이전트가 할 때만 나가요.** 다운로드, Git Push와 Pull, 내 API 키로 부르는 모델, 내가 추가한 커넥터가 있어요. 사용량이나 메뉴 막대 패널을 열면 Codex가 내 한도를 얼마나 썼는지 OpenAI에 물어요. 모델 호출은 `.ontology-atlas/llm-audit.jsonl`에 기록돼요.

[데이터·개인정보·안전](docs/guide/trust.md) · [보안](SECURITY.md)

## 한계

- **보고는 에이전트가 스스로 한 말이에요.** 빠뜨린 줄 모르는 에이전트는 빠뜨렸다고 적지 못해요. 중요한 변경은 바뀐 줄을 직접 읽으세요.
- **에이전트는 내 설정이 허용하는 만큼 써요.** 대화에서 쓰기 전에 확인하려면 설정에서 **쓰기 전에 매번 묻기**를 켜세요. 작업 티켓과 이미 허용한 명령은 묻지 않아요. 되돌리기는 연 폴더에서 바꾼 마크다운 파일과, 편집 도구로 고친 다른 파일 대부분을 되돌려요. 명령만으로 바뀐 다른 종류의 파일은 그대로 남아요. [에이전트](docs/features/agents.md)
- **일을 끝내도 폴더와 브랜치는 남아요.** **작업 삭제**를 누르면 무엇이 지워지는지 먼저 알려 주고 둘 다 지워요. 그 뒤 10초 동안은 **되돌리기**가 있어요. Windows에서는 직접 지워야 해요.
- **Git의 Pull은 저장소 어디의 파일이든 바꿀 수 있어요.** 연 폴더만이 아니에요. [Git](docs/features/git.md)
- **폴더는 설치한 앱에서만 열려요.** 웹사이트에서는 열 수 없어요.

## 현재 상태

Atlas는 아직 초기이고 자주 바뀌어요. 지도가 있으면 에이전트가 더 잘 답한다는 것은 아직 보여 주지 못했어요. 우리 벤치마크에서는 나아지지 않았고 더 느렸어요([정정 기록](docs/benchmark/README.md#current-measurement-status)). 작업 12개로 한 시험에서도 지도는 고칠 파일을 찾는 데 도움이 되지 않았고 비용이 더 들었어요([측정한 것](docs/specs/2026-12-24-after-the-feature-review.md#what-was-measured)). 지도를 만드는 비용과 실패한 곳은 [구축 측정](docs/benchmark/CONSTRUCTION.md)에 있어요.

## 문서

[Atlas란?](docs/guide/what-is-atlas.md) · [Atlas 비교](docs/guide/atlas-compared.md) · [첫 5분](docs/guide/first-five-minutes.md) · [내 코드로 첫 지도 만들기](docs/guide/from-your-repo.md) · [고객사 조직 지도 만들기 (FDE)](docs/guide/organization-folder.md) · [무엇이 개념이 되나](docs/guide/what-becomes-a-node.md) · [관계](docs/guide/relations.md) · [명세](docs/ONTOLOGY-ATLAS-SPEC.md) · [기능](docs/FEATURES.md) · [아키텍처](docs/ARCHITECTURE.md)

## 기여하기

먼저 [CONTRIBUTING.md](CONTRIBUTING.md)를 읽어 주세요. 외부 PR은 포크에서 보내요.
사람과 에이전트가 함께 따르는 규칙은 [AGENTS.md](AGENTS.md)에 있어요.

```bash
pnpm install
pnpm desktop:dev
pnpm checks:changed -- --run
```

`pnpm desktop:dev`는 앱을 실행하며 Rust 툴체인이 필요해요([데스크톱](docs/DESKTOP-MACOS.md)). `pnpm dev`는 브라우저에서 웹사이트 페이지만 보여 주고, 앱 주소는 모두 Atlas가 설치한 앱에서 실행된다는 안내 페이지를 보여 줘요.

검사 고르기, Push 전 검사와 CI, 머지, 레인 예산, 저장소 명령 전체는
[개발 검사](docs/DEVELOPMENT-CHECKS.md)에 있어요.

설치할 때 같은 패키지의 이전 버전보다 신뢰 근거가 적게 배포된 버전과, Git이나 URL에서
받아 오는 의존성은 거부해요. 설치 설정과 급한 보안 수정을 받는 방법은
[SECURITY.md](SECURITY.md#dependency-installs)에 있어요.

## Moru

모루는 아틀라스의 픽셀 물개 캐릭터이고, 나침반은 앱을 나타내는 심볼이에요. [동작 76개·포즈 16개와 원본](assets/brand/moru/README.md)이 저장소에 들어 있고, 그곳에 앱에서 모루가 나오는 자리와 직접 그린 동작 전부가 있어요.

<p>
<img src="assets/brand/moru/animated/gif/authored/moru-wave.gif" width="128" height="128" alt="인사하는 모루" />
<img src="assets/brand/moru/animated/gif/authored/moru-source-read.gif" width="128" height="128" alt="자료를 읽는 모루" />
<img src="assets/brand/moru/animated/gif/authored/moru-laptop-code.gif" width="128" height="128" alt="노트북으로 코딩하는 모루" />
<img src="assets/brand/moru/animated/gif/authored/moru-nose-balance.gif" width="128" height="128" alt="코끝으로 별을 받치는 모루" />
<img src="assets/brand/moru/animated/gif/authored/moru-heart-gift.gif" width="128" height="128" alt="하트를 건네는 모루" />
<img src="assets/brand/moru/animated/gif/authored/moru-dance.gif" width="128" height="128" alt="춤추는 모루" />
<img src="assets/brand/moru/animated/gif/authored/moru-pup-peek.gif" width="128" height="128" alt="아기 모루와 노는 모루" />
</p>

## 라이선스

[MIT](LICENSE). 서드파티 고지는 [NOTICE.md](NOTICE.md)에, 라이선스 전문은 [public/third-party-licenses.txt](public/third-party-licenses.txt)에 있어요. 픽셀 마스코트와 그 출처는 [브랜드](docs/design/brand.md)에 설명돼 있어요.
