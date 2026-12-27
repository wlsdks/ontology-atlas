---
uid: 9fef9682-47e8-42ed-b95b-0dd3eb132bf8
slug: capabilities/scheduled-automations
kind: capability
title: Automations
display_en: Automations
display_ko: 자동화
domain: domains/human-workbench
elements: []
path: src/views/automations/ui/AutomationsPage.tsx
created_by: "agent:claude-code"
dependencies: [capabilities/in-app-coding-agent]
relation_notes: { capabilities/in-app-coding-agent: "A round that is not the map check is a turn of the in-app agent, so it starts only when the person presses Run now and Claude Code is ready." }
---

Runs a check on the open folder on a schedule the person set, or a round with the person's own Claude Code when they press Run now, and keeps each result to be read.

While the app is open a tick plans the runs: a schedule runs when it is enabled, its time has come, it is allowed on this computer and it asks no agent, and nothing starts while another run is going. A map check also waits until the computer has room, and holds no turn while it waits (`src/features/library-rounds/model/round-schedule.ts:L37-L51`).

## Includes
- Schedules over the map and over the documents, Run now, Pause, and a run history.
- The map check, which compares concepts with files and Git by fixed rules and needs no agent.
- A run missed while the app was closed, caught up once.

## Excludes
- Running while the app is closed.
- Judging what a run found: `capabilities/change-review`.

## Uncertainty
- What each kind of agent round asks for was not read for this node.