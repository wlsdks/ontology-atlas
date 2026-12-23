import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { openLibrary, press } from '@/tests/helpers/library-page-harness';

const page = (title: string) => `---\ntitle: ${title}\nstatus: draft\nsources: []\n---\n\n## Summary\n\n${title}.\n`;
const LOG = [
  '# Wiki log',
  '',
  '## [2026-12-01T06:29:24.040Z] compile | sources/a.md → alpha, removed (new) | agent:claude-acp',
  '## [2026-12-02T06:35:42.350Z] lint | disagreement 0 · superseded 1 · missing-link 7 · name-without-page 5 | agent:claude-acp',
  '## [2026-12-03T06:36:55.390Z] fix | → beta (revised) | agent:claude-acp',
  '',
].join('\n');

const openLog = async () => press(await screen.findByTestId('library-index-log'));

describe("the wiki's log", () => {
  it('lists the runs newest first, with the pages of each by title', async () => {
    await openLibrary({ files: { 'wiki/alpha.md': page('Alpha page'), 'wiki/beta.md': page('Beta page'), 'wiki/_log.md': LOG } });
    await openLog();
    await waitFor(() => expect(screen.getAllByTestId('library-log-run')).toHaveLength(3));
    const runs = screen.getAllByTestId('library-log-run');
    expect(runs.map((run) => run.dataset.runKind)).toEqual(['fix', 'lint', 'compile']);
    expect(runs[2]).toHaveTextContent('New');
    expect(runs[2]).toHaveTextContent('removed (no longer here)');
    expect(within(runs[2]!).getAllByTestId('library-finding-page')).toHaveLength(1);
    expect(runs[2]).toHaveTextContent('Claude');
    expect(screen.getByTestId('library-index-log')).toHaveAttribute('aria-current', 'page');

    press(within(runs[0]!).getByRole('button', { name: 'Beta page' }));
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki'));
    expect(screen.queryByTestId('library-log')).toBeNull();
  });

  it('opens an answer that a newer one replaced, which the lists leave out', async () => {
    const answer = (previous: string) => `---\ntitle: When?\nstatus: draft\nsources: []\nanswer_question: When?\nanswer_thread: wiki/answers/first\n${previous}---\n\n## Summary\n\nMay.\n`;
    await openLibrary({ files: {
      'wiki/alpha.md': page('Alpha page'),
      'wiki/answers/first.md': answer(''),
      'wiki/answers/second.md': answer('answer_previous: wiki/answers/first\n'),
      'wiki/_log.md': '# Wiki log\n\n## [2026-12-03T06:36:55.390Z] fix | → answers/first (revised) | agent:claude-acp\n',
    } });
    await openLog();
    const run = await screen.findByTestId('library-log-run');
    expect(run).not.toHaveTextContent('no longer here');
    expect(within(run).getByRole('button', { name: 'When?' })).toHaveAttribute('title', 'wiki/answers/first.md');
  });

  it('says that nothing has run yet', async () => {
    await openLibrary({ files: { 'wiki/alpha.md': page('Alpha page') } });
    await openLog();
    expect(await screen.findByTestId('library-log-empty')).toBeInTheDocument();
  });
});
