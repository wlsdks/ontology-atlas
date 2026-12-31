---
uid: 40d408ac-5544-4838-94d8-e5f71660b8ab
slug: capabilities/decision-queue
kind: capability
title: Needs you
display_en: Needs you
display_ko: 답할 것
domain: domains/human-workbench
elements: []
path: src/views/for-you/ui/ForYouPage.tsx
created_by: "agent:claude-code"
dependencies: [capabilities/agent-session-monitor, capabilities/recorded-unknowns]
relation_notes: { capabilities/recorded-unknowns: "Its question and reserved rows come from the same walk over recorded Uncertainty lines, src-tauri/crates/vault-document/src/for_you.rs calling recorded_unknowns.", capabilities/agent-session-monitor: "A session waiting for approval or an answer is a row here only as Work's session reading reports it." }
---

Gathers in one queue what only the person can decide in the open folder and the code folder connected to it, so nothing waits unseen on another screen.

A document reserved with `review_state: human_decides` is one row with its own questions folded in, and any other recorded line that ends as a question is a row; lines that ask for a read or a run are left out (`src-tauri/crates/vault-document/src/for_you.rs:L276-L304`).

## Includes
- An Atlas agent stopped at a permission card, a Claude Code session waiting for approval or an answer in the repository Work shows (`agentsFolderOf` in `src/views/for-you/model/use-for-you-sources.ts`), a task Atlas started in any project with the first line of what its agent asks (`waitingTaskRowsOf` in `src/views/for-you/model/waiting-tasks.ts`), reserved documents and questions.
- Auto-pull of the open folder's repository, when `origin` refused the sign-in or a move failed (`src/views/for-you/model/use-for-you-sources.ts`).
- Answering a question in place: the person's words go to their agent, which writes them into the document, with undo.
- For a stopped agent, the page sends only allow once or reject once.

## Excludes
- Claude Code memory proposals: they are decided in `capabilities/harness-self-improvement`.
- Reading what an outside session asks: Atlas knows only that it waits.
- Lines an agent can settle by reading code: `capabilities/recorded-unknowns`.

## Uncertainty
- How an answer is checked against the document after the agent's turn was not read for this node.