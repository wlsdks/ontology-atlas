import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { digest, wiki } from '@/tests/e2e/library/answers/library-question-desk-harness';

const LONG_PASSAGE = 'Refund approval queues a stock restoration job; inventory changes only after that job runs. '.repeat(20);
const SOURCE = `# Refund handling\n${LONG_PASSAGE}\n`;
const SOURCE_PATH = 'sources/refund-handling.md';

describe('Library question desk Jev consent', () => {
  it('shows the exact claim and the whole original passage before consent, and sends nothing until Send', async () => {
    const judged: string[] = [];
    await openLibrary({
      address: '/en/library/?tab=wiki',
      files: {
        'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Refunds\nslug: refunds\n---\n',
        [SOURCE_PATH]: SOURCE,
        'wiki/refund-overview.md': wiki('Refund overview', SOURCE_PATH, digest(SOURCE), 'Refund approval queues a stock restoration job.'),
      },
      fallback: (command, args) => {
        if (command === 'jev_secret_status') return { stored: true, last4: '4321' };
        if (command === 'jev_judge') judged.push(String(args.payload ?? ''));
        return null;
      },
    });
    fireEvent.change(await screen.findByTestId('question-desk-input'), { target: { value: 'When does refund approval restore stock?' } });
    /* A question asked before the wiki page was read finds only the passage and stays outdated: ask again, as a person would. */
    const lead = await waitFor(() => {
      const claim = screen.queryAllByTestId('question-desk-lead').find((row) => row.dataset.leadKind === 'claim');
      const ask = screen.getByTestId<HTMLButtonElement>('question-desk-search');
      if (!claim && !ask.disabled) press(ask);
      return claim ?? Promise.reject(new Error('no lead from the wiki page yet'));
    });
    fireEvent.mouseEnter(lead);
    press(await screen.findByRole('button', { name: 'Check claim with Jev' }));
    const panel = await screen.findByTestId('question-desk-jev-consent');
    expect(JSON.parse(screen.getByTestId('question-desk-jev-payload').textContent!).state).toEqual({
      claim: 'Refund approval queues a stock restoration job.',
      evidence: LONG_PASSAGE.trim(),
    });
    expect(panel).toContainElement(screen.getByTestId('question-desk-jev-send'));
    expect(judged).toEqual([]);
    press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('question-desk-jev-consent')).toBeNull());
    expect(judged).toEqual([]);
  });
});
