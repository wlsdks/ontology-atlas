import { ask, openConversation, openLibrary, pathsUnder, press, prompted, selectText } from '@/tests/helpers/library-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { toast } from 'sonner';
import { afterEach, describe, expect, it } from 'vitest';

import { noteTextThroughRust } from '@/tests/helpers/text-commands';

const SOURCE = 'sources/room-capacity.md';
const SOURCE_TEXT = 'The current room capacity is 18 participants.\n';
const PAGE = [
  '---', 'title: Room notes', 'created_by: human', 'compiled_at: 2026-09-09T00:00:00Z',
  'sources: []', 'source_hash: {}', 'status: draft', 'summary: Notes to review.', '---', '',
  '## Summary', '', 'Room notes.', '', '## Facts', '', '## Decisions', '',
  '## Open questions', '', '## Not in sources', '',
].join('\n');

const fileButton = () => screen.queryByTestId('library-file-answer');

async function open() {
  const page = await openLibrary({ files: { [SOURCE]: SOURCE_TEXT, 'wiki/room.md': PAGE }, address: '/en/library/?tab=wiki' });
  await openConversation();
  const answers = () => pathsUnder(page.bridge, 'wiki/answers');
  return {
    page,
    answers,
    async answer(text: string) {
      page.bridge.agent.answer(`${text} (${SOURCE}:1).`);
      await screen.findByTestId('library-file-answer');
    },
    async file(count: number) {
      press(screen.getByTestId('library-file-answer'));
      await waitFor(() => expect(answers()).toHaveLength(count));
    },
  };
}

/*
 * Sonner keeps its toasts in a module store and replays every undismissed one to the next
 * `Toaster` that mounts, so a case's Undo would otherwise still stand in the next case.
 */
afterEach(() => {
  toast.dismiss();
});

/** The Undo of the newest notice that names the question; a notice never prints a file's path. */
async function undoOf(question: string) {
  const notices = (await screen.findAllByText(`Saved the answer to “${question}” in the wiki.`)).map((node) => node.closest<HTMLElement>('li')!);
  expect(notices.every((notice) => !notice.textContent.includes('wiki/'))).toBe(true);
  return within(notices[0]!).getByRole('button', { name: 'Undo' });
}

describe('Library conversation answers', () => {
  it('files an ordinary answer only when asked, undoes it, and keeps a later Compile request out of the next answer', async () => {
    const { page, answers } = await open();
    expect(screen.getByTestId('talk-empty')).not.toHaveTextContent(/map/i);
    await ask(page.bridge, 'What is the current capacity?');
    expect(fileButton()).toBeNull();
    page.bridge.agent.answer(`The capacity is 18 participants (${SOURCE}:1).`);
    await screen.findByTestId('library-file-answer');
    expect(page.bridge.writes).toEqual([]);

    press(screen.getByTestId('library-file-answer'));
    await waitFor(() => expect(answers()).toHaveLength(1));
    const filed = page.bridge.text(answers()[0])!;
    expect(filed).toContain('title: "What is the current capacity?"');
    expect(filed).toContain(`[[src:${SOURCE}#l1]]`);
    expect(filed).toContain(`${SOURCE}: unmeasured`);
    expect(filed).not.toContain('\nkind:');
    expect(page.bridge.text(SOURCE)).toBe(SOURCE_TEXT);
    expect(page.bridge.text('wiki/room.md')).toBe(PAGE);
    press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(answers()).toEqual([]));

    press(screen.getByTestId('library-open-sources'));
    press(await screen.findByTestId('library-progress-continue'));
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'thinking'));
    // No press to write stands while the request runs: the list says how far it is.
    expect(screen.getByTestId('library-writing')).toHaveAttribute('data-phase', 'reading');
    expect(screen.queryByTestId('library-progress-continue')).toBeNull();
    page.bridge.agent.answer('No page changes were needed.');
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    await waitFor(() => expect(page.bridge.files.has('wiki/_log.md')).toBe(true));
    const writesAfterCompile = page.bridge.writes.length;
    await ask(page.bridge, 'Is the earlier capacity still current?');
    page.bridge.agent.answer(`The current capacity remains 18 (${SOURCE}:1).`);
    await screen.findByTestId('library-file-answer');
    expect(page.bridge.writes).toHaveLength(writesAfterCompile);
    press(screen.getByTestId('library-file-answer'));
    await waitFor(() => expect(answers().some((path) => page.bridge.text(path)!.includes('title: "Is the earlier capacity still current?"'))).toBe(true));
  });

  it('files the same question twice as two pages, and Undo of the second keeps the first', async () => {
    const flow = await open();
    await ask(flow.page.bridge, 'What is the current capacity?');
    await flow.answer('First answer: 18 participants');
    await flow.file(1);
    const [firstPath] = flow.answers();
    const firstText = flow.page.bridge.text(firstPath);
    await ask(flow.page.bridge, 'What is the current capacity?');
    await flow.answer('Second answer: still 18 participants');
    await flow.file(2);
    const secondPath = flow.answers().find((path) => path !== firstPath)!;
    expect(flow.page.bridge.text(secondPath)).toContain('Second answer');
    press(await undoOf('What is the current capacity?'));
    await waitFor(() => expect(flow.answers()).toEqual([firstPath]));
    expect(flow.page.bridge.text(firstPath)).toBe(firstText);
  });

  it.each([false, true])('an Undo of an earlier filing cannot replace a later answer (answered before the Undo: %s)', async (answeredFirst) => {
    const flow = await open();
    await ask(flow.page.bridge, 'Question A');
    await flow.answer('Answer A');
    await flow.file(1);
    await ask(flow.page.bridge, 'Question B');
    if (answeredFirst) await flow.answer('Answer B');
    press(await undoOf('Question A'));
    await waitFor(() => expect(flow.answers()).toEqual([]));
    if (!answeredFirst) {
      expect(fileButton()).toBeNull();
      await flow.answer('Answer B');
    }
    await flow.file(1);
    const second = flow.page.bridge.text(flow.answers()[0])!;
    expect(second).toContain('title: "Question B"');
    expect(second).toContain('Answer B');
    expect(second).not.toContain('Answer A');
  });

  it('files once for a double press while the write is held, and the held write cannot clear the next answer', async () => {
    const flow = await open();
    await ask(flow.page.bridge, 'Question A');
    await flow.answer('Answer A');
    const invoke = flow.page.bridge.invoke;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let attempts = 0;
    flow.page.bridge.invoke = async (command, args) => {
      if (command === 'create_vault_text_file' && ++attempts === 1) await gate;
      return invoke(command, args);
    };
    const button = screen.getByTestId('library-file-answer');
    button.click();
    button.click();
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveTextContent('Writing');
    // The app judges the page before it writes it.
    await waitFor(() => expect(attempts).toBe(1));
    await ask(flow.page.bridge, 'Question B');
    await flow.answer('Answer B');
    release();
    await waitFor(() => expect(flow.answers()).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('library-file-answer')).toBeEnabled());
    await flow.file(2);
    expect(attempts, 'one write for each answer').toBe(2);
    const texts = flow.answers().map((path) => flow.page.bridge.text(path)!);
    expect(texts.some((text) => text.includes('title: "Question B"') && text.includes('Answer B'))).toBe(true);
    expect(texts.some((text) => text.includes('title: "Question A"') && text.includes('Answer A'))).toBe(true);
  });
});

describe('an answer the wiki cannot keep', () => {
  it('says in words why an answer that names no place in a source was not saved, with no program code', async () => {
    const { page, answers } = await open();
    await ask(page.bridge, 'What is the current capacity?');
    page.bridge.agent.answer('The capacity is 18 participants.');
    press(await screen.findByTestId('library-file-answer'));
    const refusal = await screen.findByTestId('library-file-answer-note');
    expect(refusal.textContent).toContain('Not saved');
    expect(refusal).not.toHaveTextContent(/no-cited-fact|page-not-judged|\bwrite\b/);
    expect(answers()).toEqual([]);
  });
});

describe('Library answer provenance', () => {
  const SOURCE = 'sources/room-capacity.md';
  const ORIGINAL = 'The room allows 24 participants.\n';
  const REVISED = 'The room now allows 18 participants, replacing the previous limit of 24.\n';
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  const ORIGINAL_PAGE = [
    '---', 'title: Room capacity', 'created_by: agent:claude-code',
    'compiled_at: 2026-09-08T00:00:00Z', 'sources:', `  - ${SOURCE}`,
    'source_hash:', `  ${SOURCE}: ${hash(ORIGINAL)}`,
    'status: draft', 'summary: Room capacity.', '---', '',
    '## Summary', '', 'The room allows 24 participants.', '',
    '## Facts', '', `- The room allows 24 participants. [[src:${SOURCE}#l1]]`, '',
    '## Decisions', '', '## Open questions', '', '## Not in sources', '',
  ].join('\n');

  it('files an answer about an original that changed with its evidence unmeasured and the revision it saw, and Undo restores the answer', async () => {
    const page = await openLibrary({ files: {
      'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
      [SOURCE]: ORIGINAL,
      'wiki/room.md': ORIGINAL_PAGE,
    }, address: '/en/library/?tab=sources' });
    const sourceRow = await screen.findByTestId(`library-source-${SOURCE}`);
    await waitFor(() => expect(within(sourceRow).queryByTestId('library-source-state-compiled')).not.toBeNull());

    press(screen.getByTestId('library-sources-back'));
    press(await screen.findByTestId('library-wiki-wiki/room'));
    const pane = await screen.findByTestId('library-reading-pane');
    const paragraph = await within(pane).findByText(ORIGINAL.trim(), { selector: 'p' });
    selectText(paragraph);
    await screen.findByTestId('library-selection-ask');
    press(screen.getByTestId('library-ask-evidence'));
    await waitFor(() => expect(screen.getByTestId('library-agent-dock')).toHaveAttribute('data-agent-request-kind', 'ask'));
    await prompted(page.bridge);
    page.bridge.agent.answer(`${ORIGINAL.trim()} [[src:${SOURCE}#l1]]`);
    await screen.findByTestId('library-file-answer');

    page.bridge.write(SOURCE, REVISED);
    await waitFor(() => expect(screen.getByTestId('library-wiki-wiki/room')).toHaveAttribute('title', expect.stringMatching(/changed/i)));
    press(screen.getByTestId('library-file-answer'));
    await waitFor(() => expect(pathsUnder(page.bridge, 'wiki/answers')).toHaveLength(1));
    const [answerPath] = pathsUnder(page.bridge, 'wiki/answers');
    const filed = page.bridge.text(answerPath)!;
    expect(filed).toContain(`${ORIGINAL.trim()} [[src:${SOURCE}#l1]]`);
    const retained = (await noteTextThroughRust(filed)).frontmatter;
    expect(retained.source_hash).toEqual({ [SOURCE]: 'unmeasured' });
    expect(retained.answer_source_observations).toEqual({ [SOURCE]: hash(REVISED) });
    expect(page.bridge.text('wiki/room.md')).toBe(ORIGINAL_PAGE);
    expect(page.bridge.text(SOURCE)).toBe(REVISED);

    press(screen.queryByTestId('library-place-sources') ?? screen.getByTestId('library-open-sources'));
    const changedRow = await screen.findByTestId(`library-source-${SOURCE}`);
    await waitFor(() => expect(within(changedRow).queryByTestId('library-source-state-compiled')).toBeNull());
    expect(changedRow).toHaveAttribute('title', expect.stringMatching(/different version|recorded no hash/));
    press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(pathsUnder(page.bridge, 'wiki/answers')).toEqual([]));
    await screen.findByTestId('library-file-answer');
    expect(page.bridge.text('wiki/room.md')).toBe(ORIGINAL_PAGE);
    expect(page.bridge.text(SOURCE)).toBe(REVISED);
  });
});
