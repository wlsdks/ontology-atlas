import { openLibrary, pathsUnder, press, prompted, selectText } from '@/tests/helpers/library-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';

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

describe('Library answer provenance', () => {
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
    const paragraph = await waitFor(() => [...pane.querySelectorAll('p')].find((node) => node.textContent === ORIGINAL.trim())!);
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
    const retained = parseFrontmatter(filed).frontmatter;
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
