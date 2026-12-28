import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import type { LibrarySourceRow } from '@/entities/docs-vault';
import en from '@/messages/en.json';
import { DeskEntry } from './DeskEntry';

const row = (name: string, over: Partial<LibrarySourceRow> = {}): LibrarySourceRow =>
  ({ path: `sources/${name}`, name, format: 'md', bytes: 12, mtime: 1, state: 'not-compiled', needsCompile: true, citedBy: [], ...over });

it('counts and lists the sources a page can be written from, so an empty file is none of them', () => {
  const sources = [row('plan.md'), row('empty.md', { bytes: 0, isBlank: true, needsCompile: false })];
  render(<IntlProvider locale="en" messages={en}>
    <DeskEntry docs={[]} listingVersion="1" sources={sources} onOpenWiki={() => {}} onOpenSource={() => {}} onShowSources={() => {}} />
  </IntlProvider>);
  const unwritten = screen.getByTestId('question-desk-unwritten');
  expect(within(unwritten).getByText('1')).toBeInTheDocument();
  expect(within(unwritten).getAllByRole('button').map((press) => press.dataset.testid)).toEqual(['question-desk-unwritten-sources/plan.md']);
});
