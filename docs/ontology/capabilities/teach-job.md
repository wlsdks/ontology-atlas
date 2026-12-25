---
uid: ef449b46-76b0-4b54-aef7-a8f8e525460a
slug: capabilities/teach-job
kind: capability
title: Teach the AI
display_en: Teach the AI
display_ko: AI 가르치기
domain: domains/human-workbench
elements: []
path: src/views/teach-ai/ui/TeachPage.tsx
created_by: "agent:claude-code"
dependencies: [capabilities/in-app-coding-agent]
relation_notes: { capabilities/in-app-coding-agent: "Every made-up case, question and result comes from `runQuietTurn` of src/features/acp-session, which src/views/teach-ai/model/open-folder.ts hands to the page as its only way to ask the agent; without a session that starts, no job can be done." }
---

Lets a person without engineering skill tell their agent a job in a sentence, answer what it does not know, and have the job done on pasted cases. Each answer is kept in the person's own words as a rule in the job's file, and only a person's press writes there.

What nobody said stays a blank, never a guess. A new answer to a case is refused unless every blank the case had is still in it, or a rule or the person's note settled it (`src-tauri/crates/organization-documents/src/job_answer.rs:L343-L367`).

## Includes
- Four made-up cases from the first sentence, then one plain question at a time.
- Doing cases again after a new, corrected or undone rule.
- Renaming or removing a job, the last such change undone byte for byte.
- Handing a job over in the app's conversation, its name and a ban on guessing typed and not sent.
- Copying the standing rules for an AI that cannot see the folder.
- Masking private numbers before a case leaves.

## Excludes
- Sending, paying or changing another program; a result is text to copy.
- Reading files, spreadsheets, pictures or scans on the page; the conversation reads what is in the folder.
- Cases and results on disk: only the rules are written.

## Uncertainty
- Refusing to choose or grade a person, or to advise on a body, is the model's judgment, not a check in code.
- Tried with Claude only; no run has used a real shop's material.