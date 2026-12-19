import { dataBlock, oneLine } from '@/shared/lib/agent-request/data-block';

type Say = (key: string, values?: Record<string, string | number>) => string;

const AGENT_NAME = '<your name>';

/**
 * The form of `docs/contracts/repeated-fixes.md`, word for word: field names, values and headings
 * stay English in every language, so Atlas and other tools can read the pages.
 */
export const REPEATED_FIXES_FORM = `repeated-fixes/<short-name>.md
---
repeated_fixes_schema: repeated-fixes/v1
title: "<what keeps going wrong>"
fixes:
  - "<full commit hash>"
---
## What went wrong
## Why nothing stopped it
## Each time
- <full commit hash> <one plain sentence>

repeated-fixes/overview.md
---
repeated_fixes_schema: repeated-fixes-overview/v1
found_by: "<your name>"
looks:
  - "<date of this look, YYYY-MM-DD>"
order:
  - "<short-name of the worst group>"
---`;

/**
 * What the person's agent is asked: read the history since a day, group what was fixed after it had
 * been merged, and write one page per group. The overview names the agent as the screen does.
 * Each path stands alone in a block the request calls data: a folder can be named like an order.
 */
export function missedRequest(
  { agent, repository, folder, since }: { agent: string; repository: string; folder: string; since: string },
  say: Say,
): string {
  return say('checks.missed.prompt', {
    repository: dataBlock([oneLine(repository)]),
    folder: dataBlock([oneLine(folder)]),
    since,
    form: REPEATED_FIXES_FORM.replace(AGENT_NAME, oneLine(agent).replaceAll('"', '')),
  });
}
