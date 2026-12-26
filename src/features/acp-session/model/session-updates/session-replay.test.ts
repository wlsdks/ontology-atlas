import { describe, expect, it } from 'vitest';

import type { AcpEvent } from '../conversation/acp-events';
import { withRequestLine } from '@/shared/lib/agent-request/request-line';
import { CLAUDE_HISTORY, CODEX_HISTORY } from '@/tests/fixtures/acp-session-load';
import { createSessionReplay, isToldUpdate } from './session-replay';

const told = (updates: readonly Record<string, unknown>[], alreadyShown = false) => {
  const replay = createSessionReplay('s-1', alreadyShown);
  for (const update of updates) replay.tell(replay.rows, update);
  return replay.rows;
};
/** One short line per row: its kind and its words, or a tool's name and how it ended. */
const lines = (rows: readonly AcpEvent[]) => rows.map((row) =>
  row.kind === 'tool' ? `tool: ${row.title} ${row.status}` : `${row.kind}: ${row.text}`);
const words = (kind: string, text: string, messageId?: string) => ({ sessionUpdate: kind, content: { type: 'text', text }, messageId });

describe('a conversation its agent tells again', () => {
  it('comes back as Claude sends it: prompts, thoughts, calls and answers where they happened', () => {
    expect(lines(told(CLAUDE_HISTORY))).toEqual([
      'user: What takes money?',
      'thought: Look at the map first.',
      'tool: mcp__atlas-vault__get_concepts completed',
      'agent: A charge does.',
      'user: Write it down.',
      'tool: Edit capabilities/charge.md completed',
      'agent: Written.',
      'tool: pnpm test pending',
    ]);
  });

  it('comes back as Codex sends it, each call in one finished line', () => {
    expect(lines(told(CODEX_HISTORY))).toEqual([
      'user: What takes money?',
      'thought: Look at the map first.',
      'tool: mcp.atlas-vault.get_concepts completed',
      'agent: I read the map.\n\nA charge does.',
      'user: Run the tests.',
      'tool: pnpm test completed',
      'agent: They pass.',
    ]);
  });

  it('keeps two prompts apart, and the blocks of one prompt together', () => {
    expect(lines(told([
      words('user_message_chunk', 'What takes money?', 'u-1'),
      words('user_message_chunk', 'From the file I have open.', 'u-1'),
      words('user_message_chunk', 'Never mind.', 'u-2'),
    ]))).toEqual(['user: What takes money?\nFrom the file I have open.', 'user: Never mind.']);
  });

  it.each(['[Request interrupted by user]', '[Request interrupted by user for tool use]'])('leaves out the mark Claude keeps where a turn was stopped: %s', (mark) => {
    expect(lines(told([
      words('user_message_chunk', 'Write two pages.'),
      words('user_message_chunk', mark),
      words('user_message_chunk', 'Write one.'),
      words('agent_message_chunk', 'Written.'),
    ]))).toEqual(['user: Write two pages.', 'user: Write one.', 'agent: Written.']);
  });

  it('shows a request Atlas wrote as its short line again, and what the person typed as they typed it', () => {
    const rows = told([
      words('user_message_chunk', withRequestLine('Read `sources/a.md`.\n\n## When done\nSay so.', 'Read the new sources'), 'u-1'),
      words('agent_message_chunk', 'Read.', 'm-1'),
      words('user_message_chunk', 'Who decides?', 'u-2'),
    ]);
    expect(rows.filter((row) => row.kind === 'user').map(({ text, shown }) => ({ text, shown }))).toEqual([
      { text: 'Read `sources/a.md`.\n\n## When done\nSay so.', shown: 'Read the new sources' },
      { text: 'Who decides?', shown: undefined },
    ]);
  });

  it('never hides what the person typed behind the short line of the request before it', () => {
    const rows = told([
      words('user_message_chunk', withRequestLine('Do the thing.', 'Fix the form')),
      words('user_message_chunk', 'Stop, use the other file.'),
    ]);
    expect(lines(rows)).toEqual(['user: Do the thing.', 'user: Stop, use the other file.']);
  });

  it('draws nothing for a kind of update that only names something every object has', () => {
    for (const kind of ['constructor', 'toString', '__proto__']) {
      expect(isToldUpdate(kind), kind).toBe(false);
      expect(told([words(kind, 'Not a line of the conversation.')]), kind).toEqual([]);
    }
  });

  it('is not told twice on a screen that still holds it, whether before the answer or after', () => {
    expect(told(CLAUDE_HISTORY, true)).toEqual([]);
    const replay = createSessionReplay('s-1', true);
    replay.loading = false;
    const rows: AcpEvent[] = [];
    replay.tell(rows, words('agent_message_chunk', 'The build you left running ended.'));
    expect(lines(rows), 'what the agent says on its own').toEqual(['agent: The build you left running ended.']);
    for (const update of CLAUDE_HISTORY) replay.tell(rows, update);
    expect(rows).toHaveLength(1);
  });
});
