import { expect, it } from 'vitest';

import type { StepKind } from '@/shared/lib/work-status/tauri-work-status';

import { doesOf } from './step-does';

const at = (tool: string, words: string[], kind: StepKind | null = null) => doesOf({ tool, line: { words, kind, full: null, description: null, scriptLines: null } });

it.each([
  ['Read', ['a.ts'], null, 'reads'],
  ['Write', ['a.ts'], null, 'edits'],
  ['WebSearch', ['git pull'], null, 'web'],
  ['Bash', ['cargo', 'nextest'], 'test', 'tests'],
  ['Bash', ['pnpm', 'lint'], 'lint', 'builds'],
  ['Bash', ['cat', 'a.ts'], null, 'reads'],
  ['Bash', ['cat', '>', 'a.ts'], null, 'runs'],
  ['Bash', ['git', 'push'], null, 'runs'],
  ['Bash', [], null, 'runs'],
] as const)('%s %j of kind %s: %s', (tool, words, kind, does) => {
  expect(at(tool, [...words], kind)).toBe(does);
});
