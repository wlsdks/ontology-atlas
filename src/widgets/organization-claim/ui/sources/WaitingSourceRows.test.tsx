import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';

const texts = vi.hoisted(() => new Map<string, string>());
const read = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/library/source-text-client', () => ({ readSourceUnits: read }));

import { WaitingSourceRows } from './WaitingSourceRows';

const NOTE = 'sources/notes/2025-12-23-4.md';
const FILE = 'sources/2026-11-09-kickoff.md';

const rows = (sources: readonly string[]) => (
  <IntlProvider locale="en" messages={en} timeZone="UTC">
    <WaitingSourceRows rootPath="/acme" sources={sources} label="Waiting" onOpen={() => {}} />
  </IntlProvider>
);

beforeEach(() => {
  texts.clear();
  read.mockReset();
  read.mockImplementation((_root: string, path: string) => texts.has(path)
    ? Promise.resolve({ units: texts.get(path)!.split('\n').map((text) => ({ text })) })
    : Promise.reject(new Error('gone')));
});

it('names a typed note by its words and its day, and a file by its name, reading only the note', async () => {
  texts.set(NOTE, '\nFinance signs refunds\nAbove 300');
  render(rows([NOTE, FILE]));
  expect((await screen.findByTestId('organization-waiting-words')).textContent).toBe('Finance signs refunds');
  const [note, file] = screen.getAllByTestId('organization-waiting-source');
  expect(note.textContent).not.toContain('2025-12-23-4.md');
  expect(note.textContent).toContain('December 23, 2025');
  expect(note.title).toBe(NOTE);
  expect(file.textContent).toBe('2026-11-09-kickoff.md');
  expect(read.mock.calls).toEqual([['/acme', NOTE]]);
});

it('keeps the day of a note it cannot read, and reads a note number again once another note took it', async () => {
  const view = render(rows([NOTE]));
  expect(screen.getByTestId('organization-waiting-source').textContent).toContain('December 23, 2025');
  view.rerender(rows([]));
  texts.set(NOTE, 'The second note of that number');
  view.rerender(rows([NOTE]));
  expect((await screen.findByTestId('organization-waiting-words')).textContent).toBe('The second note of that number');
});

it('says which sources were read and which wait for the next reading, and folds only those past the number shown', () => {
  const sources = Array.from({ length: 9 }, (_, index) => `sources/file-${index}.md`);
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <WaitingSourceRows rootPath="/acme" sources={sources} label="Sources" onOpen={() => {}} shown={8} stateOf={(source) => (source === sources[0] ? 'read' : source === sources[7] ? 'next' : 'waits')} />
    </IntlProvider>,
  );
  const drawn = screen.getAllByTestId('organization-waiting-source');
  expect(drawn.map((row) => row.textContent)).toEqual(['file-0.mdRead', ...Array.from({ length: 6 }, (_, index) => `file-${index + 1}.md`), 'file-7.mdRead next time']);
  expect(screen.getByRole('button', { name: 'Show all (9)' })).toBeInTheDocument();
});
