[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>일은 에이전트가 했어요. 무엇이 바뀌었고 무엇을 내가 정할지, 지도에서 봐요.</strong></p>

<p align="center">
  Ontology Atlas는 AI 에이전트에게 맡긴 일을 위한 데스크톱 앱이에요.<br />
  내 코드의 지도를, 고객사에 들어가 일할 때는 그 회사의 팀과 시스템 지도를, 나와 에이전트가 함께 내 컴퓨터 폴더의 마크다운 파일로 쌓아요. 의존 관계마다 이어진 이유를 적어 둘 수 있어요.
</p>

<p align="center">
  <a href="https://ontologyatlas.com/ko/download/"><strong>받기</strong></a> ·
  <a href="https://ontologyatlas.com/ko/guide/">가이드</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![Atlas 지도를 9초 동안 보여 주는 반복 영상: Vault validation 역량을 고르면 그 역량이 기대는 것과 그것을 쓰는 것으로 가는 선이 밝아지고, 패널이 열려 그 이름을 보여 줘요](docs/assets/readme/map-select.gif)

## 왜 Atlas인가

코딩 에이전트가 코드를 바꾸는 속도가 이제 팀이 머릿속에 그림을 유지하는 속도보다
빨라요. Atlas는 그 그림을 코드 옆에 둬요. 각 부분이 무엇을 위한 것인지, 어느
파일이 구현하는지, 무엇이 무엇에 기대는지, 아직 아무도 모르는 것이 무엇인지까지요.
에이전트는 작업 전에 그 그림을 읽고 작업 뒤에 갱신을 제안해요. 나는 변경마다 마크다운
diff로 보고 그대로 두거나, 고치거나, 거절해요.

- **에이전트가 맥락을 갖고 시작해요.** Claude Code, Codex, Cursor, Antigravity가 MCP로 작업에 걸린 개념, 코드 경로, 의존 관계, 아직 풀리지 않은 질문을 읽어요.
- **기록은 내가 가져요.** `atlas/` 폴더에 개념마다 마크다운 파일 하나가 있고, 코드처럼 Git®으로 버전을 관리하고 리뷰해요.
- **무엇이 사실인지는 내가 정해요.** 에이전트가 고친 내용은 모두 마크다운 diff로 남아서, 그대로 두거나 고치거나 되돌릴 수 있어요. 앱 안 대화에서는 에이전트가 내 설정대로 물어보고, 폴더에서 바꾼 마크다운 파일과 편집 도구로 고친 다른 파일 대부분은 되돌리기로 되돌릴 수 있어요.
- **모르는 것은 모른다고 해요.** 지도의 선은 선언된 관계일 뿐, 실행 시 영향의 증거가 아니에요. 근거가 없으면 안전이 아니라 미확인으로 보여요.

코드 그래프, 위키, Obsidian, `CLAUDE.md`와는 무엇이 다를까요? [Atlas 비교](https://ontologyatlas.com/ko/guide/atlas-compared/)에
정리했고, 그쪽 도구가 더 나은 경우도 적어 뒀어요.

## 빠른 시작

1. **설치**: [다운로드 페이지](https://ontologyatlas.com/ko/download/)에서 앱을 받으세요.
2. **폴더 열기**: Atlas는 폴더 안의 마크다운을 그 자리에서 읽거나 저장소에 `atlas/` 폴더를 새로 만들고, 무엇이든 쓰기 전에 경로를 먼저 보여 줘요.
3. **에이전트 연결**: **에이전트**의 **MCP 연결** 탭에서 쓰는 도구의 **연결**을 누르고, 에이전트를 다시 시작한 뒤 다음 작업에 대해 물어보세요.

macOS(Apple Silicon)용 앱은 서명과 공증을 거쳤고, 앱 안에 MCP 서버가 들어 있어요. Linux x64용은 glibc 2.35 이상(Ubuntu 22.04, Debian 12, Fedora)에서 쓰는 `.deb`, `.rpm`, AppImage로 나와요. Windows x64는 서명하지 않은 베타예요. Intel Mac과 Arm Linux용 앱은 없어요. [소스 체크아웃에서 MCP 서버를 실행](mcp/README.md#1-register-with-an-agent)해 코딩 에이전트를 연결하세요. [릴리스](https://github.com/wlsdks/ontology-atlas/releases)에 버전마다 파일과 체크섬이 있어요. GitHub에서 **Pre-release** 표시가 붙은 릴리스는 베타예요. Mac과 Linux 앱은 정식 릴리스로만 업데이트되기 때문에, 베타는 직접 내려받아 설치한 사람만 쓰게 돼요. Windows 베타는 스스로 업데이트하지 않아요.

## 화면 둘러보기

Atlas에는 두 가지 폴더가 있어요. 내 코드의 지도인 **코드**와, 고객사 조직의 지도인 **FDE**예요. 어떤 화면이 보일지는 폴더 안의 파일이 정해요.

### 코드: 내 코드의 지도

에이전트 작업을 커밋하면, 문서에 적힌 파일이 그 뒤로 바뀐 기능이 지도에 표시돼요.

![이 저장소 자체의 온톨로지를 그린 Atlas 지도에서 Vault validation 역량을 고른 모습: 그 역량이 기대는 개념과 그것을 쓰는 MCP tool server로 밝은 선이 이어지고, 오른쪽 패널에 기대는 개념 4개와 쓰는 개념 1개가 나와요](docs/assets/readme/topology-overview.png)

**지도** — 개념을 고르면 그 개념이 기대는 것과 그것을 쓰는 것으로 가는 선이 밝아지고, 패널이 하나씩 이름을 보여 줘요. 평면과 뉴런은 같은 개념을 다르게 보는 두 보기예요. [지도](docs/features/map/README.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/neural.png" alt="지도의 뉴런 보기: 온톨로지를 입체로 그린 화면에서 역량 하나를 고르면, 그 역량이 기대는 것과 그 역량을 쓰는 것이 패널에 나와요" /><br /><b>지도 · 뉴런</b> — 같은 개념을 돌려 볼 수 있는 입체로 그려요. 하나를 고르면 무엇에 기대고 무엇이 그것을 쓰는지 보여요.</td>
<td width="50%"><img src="public/gateway/projects.ko.webp" alt="도메인: 도메인마다 그 안의 역량과 요소를 담은 블록, 오른쪽에 확인할 문서, 최근 7일 동안 바뀐 것" /><br /><b>도메인</b> — 프로젝트의 도메인마다 무엇이 들어 있는지, 문서를 쓴 뒤 코드가 바뀐 곳은 어디인지, 이번 주에 무엇이 바뀌었는지.</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/library.ko.webp" alt="위키: 왼쪽에 자료·기록·문서, 가운데에 찾기 입력란, 그 아래 최근에 쓴 위키 문서" /><br /><b>위키</b> — 문서가 들어가면 출처가 달린 위키 문서가 나와요. 구절을 찾고 원문에서 확인해요.</td>
<td width="50%"><img src="public/gateway/harness.ko.webp" alt="하네스: 에이전트가 이 저장소에서 읽는 파일과 크기, 그리고 목록 옆에 열어 둔 스킬 파일 하나" /><br /><b>하네스</b> — 에이전트가 이 저장소에서 읽는 것, 실행 전에 막히는 것, 끝나고 검사받는 것.</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/changes.ko.webp" alt="머지 기록: 하루 동안 머지된 변경 수, 그 변경이 닿은 지도의 개념, 어떤 개념도 기록하지 않은 변경" /><br /><b>머지 기록</b> — 기간 동안 무엇이 머지됐고 지도의 어느 개념에 닿았는지 보여 주고, 그 뒤의 커밋과 파일로 이어져요.</td>
<td width="50%"><img src="public/gateway/git.ko.webp" alt="Git: 왼쪽에 커밋 칸, 네 개 중 세 개를 고른 커밋 안 한 파일, 커밋 기록, 오른쪽에 개념 문서와 코드와 테스트에서 바뀐 줄" /><br /><b>Git</b> — 저장소 전체의 변경을 한 줄씩 읽고, 파일을 골라 커밋해요. 옆 탭에서는 같은 기록을 개념별로 봐요.</td>
</tr>
</table>

코드 폴더에는 이런 기능도 있어요.

- **리뷰**의 미검증 탭은 개념 문서에 적힌 풀리지 않은 질문을 모아요. 코드로 답할 수 있는 것은 에이전트가 풀고, 나머지는 내 답을 기다려요. [미검증](docs/features/unknowns.md)
- **에이전트**에서 코딩 에이전트를 MCP로 연결하고, 앱 안에서 대화하고, 쓸 모델을 설정해요. [에이전트](docs/features/agents.md)
- **지도에 아직 없는 코드 기능 채우기**를 시작하면 코드에서 찾은 기능이 지도에 다 올라가거나 내가 멈출 때까지 에이전트에게 요청을 이어서 보내요.
- **자동화**는 정한 시간에 점검하고 실행마다 찾은 것을 보여 줘요. **설정** › **온톨로지 폴더** › **자동화**에서 열어요. [자동화](docs/features/automations.md)
- **하네스**의 **개선**은 Claude Code 세션이 어땠는지 보고 메모를 최대 세 개 제안하고, **충돌**은 워크트리의 브랜치 가운데 서로 부딪힐 것을 알려 줘요. 둘 다 macOS에서 돼요. [하네스](docs/features/harness.md)
- **의미 검색**은 위키에서 다른 말이나 다른 언어로 쓴 구절도 찾아요. 내 컴퓨터의 모델을 쓰고, 설정하기 전에는 꺼져 있어요. [위키](docs/features/library/workspace.md)
- **작업**에서는 Claude Code에게 일을 맡겨요. 일마다 폴더와 브랜치가 따로 생겨요(macOS와 Linux에서만). 어느 에이전트가 나를 기다리는지, 저마다 어느 파일에서 무엇을 하는지, 무엇이 이 컴퓨터를 바쁘게 하는지, 아직 머지되지 않은 것은 무엇인지 보여 줘요. `g`를 누르고 `w`를 누르면 열려요. [작업](docs/features/work-status.md)
- **내 차례**는 나만 정할 수 있는 일을 한곳에 모아요. 권한을 기다리며 멈춘 에이전트, 답을 기다리는 Claude Code 세션, 열린 결정이 있고, 줄마다 그 일을 정하는 화면이 열려요. `g` 다음 `y`를 눌러요. [내 차례](docs/features/for-you.md)

### FDE: 고객사 조직의 지도

포워드 디플로이드 엔지니어처럼 고객 조직 안에서 일하는 사람을 위한 폴더예요. 조직 폴더에는 코드가 없어요. 내 메모와 고객이 건넨 문서를 넣으면 코딩 에이전트가 읽고 기록을 쓰고, 기록마다 문서에 적힌 것인지, 들은 것인지, 본 것인지, 언제인지, 정확히 어떤 말이었는지가 남아요. 어느 설명이 맞는지는 내가 정해요. **새로 만들기**에서 **FDE**를 고르면 시작돼요. 에이전트가 읽은 내용은 그 에이전트의 제공자에게 가요. 에이전트, 자동화, Git 화면도 있어요. 사진은 예시 폴더예요. [조직](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="오늘: 먼저 챙길 일과 그 이유, 날짜 줄 위의 약속, 물어볼 질문" /><br /><b>오늘</b> — 아침마다 먼저 챙길 것, 기한이 다가오는 약속, 누구에게 무엇을 물을지.</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="지도: 부서, 자리, 시스템, 결정, 약속이 선으로 이어지고 엇갈린 설명과 늦은 약속이 표시된 화면" /><br /><b>지도</b> — 누가 무엇을 정하고 하고 약속하는지, 설명이 어디서 어긋나고 무엇을 아직 모르는지.</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="흐름: 한 가지 일을 맡은 사람별로 그린 화면. 본 것은 실선, 문서에 있는 것은 점선" /><br /><b>흐름</b> — 일이 실제로 누구 손을 거쳐 어떻게 흘러가는지, 단계마다 직접 본 것인지 문서에만 있는 것인지.</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="조직: 누가 정하고 맡고 하는지 보여 주는 조직도와 아무도 맡지 않은 결정" /><br /><b>조직</b> — 누가 어느 자리에서 무엇을 맡는지, 그리고 회의마다 준비할 내용.</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="지표: 목표별 숫자, 목표선과 함께 그린 지표 하나, 비교를 확신할 수 없는 이유" /><br /><b>지표</b> — 목표마다 숫자가 움직였는지, 그 비교를 얼마나 믿을 수 있는지.</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="산출물: 문서에 적힌 것과 실제를 나란히 놓고 출처를 단 보고서" /><br /><b>산출물</b> — 에이전트가 초안을 쓰는 보고서, 주간 보고, 작업 범위. 줄마다 폴더와 대조해요.</td>
</tr>
</table>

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
쓰는 부품) 중 하나예요. `uid`는 바뀌지 않고, `slug`는 지금의 주소이며, `path`는 그 개념이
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

- 계정, Atlas 서버, 텔레메트리가 없어요. 지도는 내가 고른 폴더에 평범한 마크다운으로 남아요. 내 프로젝트 안에 Atlas가 확인을 받고 만드는 `atlas/` 폴더, `~/Ontology Atlas` 아래 새 폴더, 또는 내가 직접 고른 폴더예요.
- 내 API key나 로컬 모델로 모델을 부르는 기능은 직접 켜야 쓸 수 있고, 호출마다 목적지가 `.ontology-atlas/llm-audit.jsonl`에 기록돼요.
- 연결한 코딩 에이전트는 내 질문과 읽은 맥락을 자기 제공자에게 보낼 수 있어요. 이 전송은 Atlas의 기록에 들어가지 않아요.
- 새 버전이 있는지 보려고 앱이 ontologyatlas.com의 공개 파일 하나를 읽어요. 이 요청에는 파일, 폴더 이름, 계정이 담기지 않아요. 설정 › 정보에서 끌 수 있어요.

[신뢰에 관하여](docs/guide/trust.md) · [보안](SECURITY.md)

## 한계

- **앱 안 대화에서는 에이전트가 내 설정이 허용하는 만큼 쓰고, 폴더에서 바꾼 마크다운 파일과 편집 도구로 고친 다른 파일 대부분은 되돌릴 수 있어요.** Claude Code와 Codex는 그 프로그램의 내 설정대로 물어요. API 키나 로컬 모델로 일하는 에이전트는 폴더의 마크다운을 묻지 않고 써요. Atlas의 지도 도구로 개념을 지우거나 합칠 때는 항상 물어요. 설정에서 **쓰기 전에 매번 묻기**를 켜면 모든 쓰기를 물어요. 다만 그 에이전트의 내 설정이나 프로젝트 설정이 허용한 명령은 묻지 않아요. MCP로 연결한 에이전트는 그 도구의 권한 규칙에 따라 써요. [에이전트](docs/features/agents.md)
- **Atlas는 설치한 앱에서만 써요.** 앱은 Apple Silicon Mac용, Linux x64용, 베타인 Windows x64용이 있어요. 브라우저에서는 폴더를 열 수 없고, 웹사이트는 지도를 그리지 않아요. [다운로드](docs/features/download.md)
- **머지 기록은 공개 GitHub 풀 리퀘스트만 읽어요.** 직접 눌러야 읽고, 목록이 일부만 나올 수 있어요. 비공개 풀 리퀘스트는 읽지 않아요. [변경 브리핑](docs/features/change-briefing.md)
- **Git의 Pull은 열어 둔 폴더만이 아니라 저장소 어디의 파일이든 바꿀 수 있어요.** [Git](docs/features/git.md)

## 현재 상태

Atlas는 아직 초기 단계예요. 우리 벤치마크에서는 Atlas를 썼을 때 더 나은 답을 아직
확인하지 못했고, Atlas 쪽이 더 느렸어요([정정 기록](docs/benchmark/README.md#current-measurement-status)).
구축 실험과 그 실패, 한계는 [구축 측정](docs/benchmark/CONSTRUCTION.md)에 있어요.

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

검사 고르기, 푸시 전 검사와 CI, 머지, 레인 예산, 저장소 명령 전체는
[개발 검사](docs/DEVELOPMENT-CHECKS.md)에 있어요.

설치할 때 같은 패키지의 이전 버전보다 신뢰 근거가 적게 배포된 버전과, Git이나 URL에서
받아 오는 의존성은 거부해요. 설치 설정과 급한 보안 수정을 받는 방법은
[SECURITY.md](SECURITY.md#dependency-installs)에 있어요.

## Moru

모루는 아틀라스의 픽셀 물개 캐릭터이고, 나침반은 앱을 나타내는 심볼이에요. [동작 73개·포즈 16개와 원본](assets/brand/moru/README.md)이 저장소에 들어 있고, 그곳에 앱에서 모루가 나오는 자리와 직접 그린 동작 전부가 있어요.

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
