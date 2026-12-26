/** What the person undid is told to Claude Code with their next message, in its row, and once. */
import { afterEach, expect, it } from 'vitest';

import { inTalk, openPanel, press, resetPanel, say, stands, userRows, waitFor } from '@/tests/helpers/panel-over-talk';
import { noteFilesUndone } from '@/shared/lib/agent-undo';

afterEach(resetPanel);

const line = (...files: string[]) => `filesUndone:${JSON.stringify({ files: files.map((file) => `\`${file}\``).join(', '), more: 0 })}`;

async function afterOneTurn() {
  const opened = await openPanel();
  await say(opened.claude, 'Write two notes.');
  await inTalk(() => opened.claude.finish());
  await stands('ready');
  const conversationId = opened.talk.did.opened[0]!.id;
  return { ...opened, undo: (...files: string[]) => noteFilesUndone({ conversationId, files }) };
}

it('says it in the row that is sent, once, and in no other conversation', async () => {
  const { claude, undo } = await afterOneTurn();
  undo('notes/a.md', 'notes/b.md');
  noteFilesUndone({ conversationId: 'another', files: ['c.md'] });
  expect(claude.asked, 'an undo sends nothing').toHaveLength(1);
  await say(claude, 'What is there now?');
  const told = `What is there now?\n\n${line('notes/a.md', 'notes/b.md')}`;
  expect(claude.asked[1]).toBe(told);
  expect(userRows()[1]).toBe(told);
  await inTalk(() => claude.finish());
  await stands('ready');
  await say(claude, 'And now?');
  expect(claude.asked[2]).toBe('And now?');
});

it('says it with a message that waits for the turn that runs', async () => {
  const { claude, undo } = await afterOneTurn();
  await say(claude, 'Go on.');
  undo('notes/a.md');
  press('Then stop.');
  await waitFor(() => expect(claude.asked).toHaveLength(3));
  expect(claude.asked[2]).toBe(`Then stop.\n\n${line('notes/a.md')}`);
});
