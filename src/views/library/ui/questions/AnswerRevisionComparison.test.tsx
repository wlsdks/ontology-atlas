import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import type { NoteText } from '@/shared/lib/open-vault/open-vault-protocol';
import { noteTextThroughRust } from '@/tests/helpers/text-commands';
import { AnswerRevisionComparison } from './AnswerRevisionComparison';

const BEFORE = 'The previous answer.';

function Comparison({
  after,
  notes,
  knownOriginalPaths,
  onOpenSource,
}: {
  after: string;
  notes: { before: NoteText; after: NoteText };
  knownOriginalPaths?: ReadonlySet<string>;
  onOpenSource: (path: string, anchor?: string) => void;
}) {
  const t = useTranslations('library');
  return (
    <AnswerRevisionComparison
      open
      question="Where is the source?"
      before={BEFORE}
      after={after}
      notes={notes}
      problems={[]}
      error={null}
      saving={false}
      onClose={() => {}}
      onSave={() => {}}
      onOpenSource={onOpenSource}
      knownOriginalPaths={knownOriginalPaths}
      t={t}
    />
  );
}

async function renderComparison(props: Omit<ComponentProps<typeof Comparison>, 'onOpenSource' | 'notes'> & {
  onOpenSource?: (path: string, anchor?: string) => void;
}) {
  const onOpenSource = props.onOpenSource ?? vi.fn();
  const notes = { before: await noteTextThroughRust(BEFORE), after: await noteTextThroughRust(props.after) };
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <Comparison {...props} notes={notes} onOpenSource={onOpenSource} />
    </IntlProvider>,
  );
  return { onOpenSource };
}

describe('AnswerRevisionComparison source citations', () => {
  it('opens a known citation with its exact path and anchor', async () => {
    const { onOpenSource } = await renderComparison({
      after: 'A measured fact [[src:sources/%EC%84%A4%EA%B3%84.md#l2|원문]]',
      knownOriginalPaths: new Set(['sources/설계.md']),
    });

    const citation = await screen.findByRole('button', {
      name: 'Open original source sources/설계.md · line 2',
    });
    expect(citation).toHaveTextContent(/^원문$/);
    expect(citation).toHaveAttribute('data-source-path', 'sources/설계.md');
    expect(citation).toHaveAttribute('data-source-anchor', 'l2');

    fireEvent.click(citation);
    expect(onOpenSource).toHaveBeenCalledWith('sources/설계.md', 'l2');
  });

  it('keeps citation filenames with spaces and parentheses operable in raw and encoded forms', async () => {
    const { onOpenSource } = await renderComparison({
      after: [
        'Raw [[src:sources/Team notes (v2).md#l2]]',
        'Encoded [[src:sources/Team%20notes%20(v2).md#l2]]',
      ].join('\n\n'),
      knownOriginalPaths: new Set(['sources/Team notes (v2).md']),
    });

    const citations = await screen.findAllByRole('button', {
      name: 'Open original source sources/Team notes (v2).md · line 2',
    });
    expect(citations).toHaveLength(2);
    // Unlabelled: the place in words, and the file, since no head names it here.
    for (const citation of citations) expect(citation).toHaveTextContent(/^Team notes \(v2\), line 2$/);

    fireEvent.click(citations[0]!);
    fireEvent.click(citations[1]!);
    expect(onOpenSource).toHaveBeenNthCalledWith(1, 'sources/Team notes (v2).md', 'l2');
    expect(onOpenSource).toHaveBeenNthCalledWith(2, 'sources/Team notes (v2).md', 'l2');
  });

  it('says only the place for the one original the column head already names', async () => {
    await renderComparison({
      after: ['---', 'sources:', '  - sources/plan.md', '---', 'The freeze is on 2026-10-06 [[src:sources/plan.md#l7]]'].join('\n'),
      knownOriginalPaths: new Set(['sources/plan.md']),
    });

    const citation = await screen.findByRole('button', { name: 'Open original source sources/plan.md · line 7' });
    expect(citation).toHaveTextContent(/^plan, line 7$/);
  });

  it('marks a citation missing when the allow-list excludes its path', async () => {
    const { onOpenSource } = await renderComparison({
      after: 'A fact [[src:sources/missing.md#l1]]',
      knownOriginalPaths: new Set(['sources/storage.md']),
    });

    const citation = (await screen.findByText('missing, line 1')).closest('[data-citation-address]');
    expect(citation?.tagName).toBe('SPAN');
    expect(citation).toHaveAttribute(
      'title',
      'Original source not in this folder: sources/missing.md',
    );
    expect(screen.queryByRole('button', { name: /Open original source/ })).toBeNull();
    expect(onOpenSource).not.toHaveBeenCalled();
  });

  it('keeps the citation visibly unavailable without a source allow-list', async () => {
    await renderComparison({
      after: 'A fact [[src:sources/storage.md#l1]]',
    });

    const citation = (await screen.findByText('storage, line 1')).closest('[data-citation-address]');
    expect(citation?.tagName).toBe('SPAN');
    expect(citation).toHaveAttribute(
      'title',
      'Source navigation is unavailable: sources/storage.md',
    );
    expect(screen.queryByRole('button', { name: /Open original source/ })).toBeNull();
  });
});
