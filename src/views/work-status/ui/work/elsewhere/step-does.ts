import type { AgentStep } from '@/shared/lib/work-status/tauri-work-status';

export type StepDoes = 'reads' | 'edits' | 'tests' | 'builds' | 'web' | 'runs';

const EDITS = new Set(['Edit', 'MultiEdit', 'NotebookEdit', 'Write']);
const READS = new Set(['Glob', 'Grep', 'LS', 'Read']);
/** Commands that only show files, whatever follows them. */
const SHOWS = new Set(['cat', 'grep', 'head', 'ls', 'rg', 'tail', 'wc']);

/** What a step is at, for its mark: from the tool, and for a command from its kind or its first word. What is not certain only runs. */
export function doesOf({ tool, line }: Pick<AgentStep, 'tool' | 'line'>): StepDoes {
  if (EDITS.has(tool)) return 'edits';
  if (READS.has(tool)) return 'reads';
  if (tool === 'WebFetch' || tool === 'WebSearch') return 'web';
  if (line.kind === 'test') return 'tests';
  if (line.kind !== null) return 'builds';
  return SHOWS.has(line.words[0] ?? '') && !line.words.includes('>') ? 'reads' : 'runs';
}
