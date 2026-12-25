import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import messages from '../../../../messages/ko.json';
import { newCase, newWork, type JobWork } from '../model/job-work';
import type { JobActs } from '../model/use-job-acts';
import { JobTabs } from './JobTabs';

const words = messages.teachAi;

function show(over: Partial<JobWork> = {}, acts: Partial<JobActs> = {}) {
  const given = { rename: vi.fn(async () => null as string | null), lookAt: vi.fn(() => null), remove: vi.fn(async () => null as string | null), ...acts };
  const works = [{ ...newWork('a', 'Quotes', 'q.md'), ...over }, newWork('b', 'Refunds', 'r.md')];
  render(
    <IntlProvider locale="ko" messages={messages}>
      <button type="button">elsewhere</button>
      <JobTabs works={works} open="a" isAdding={false} first={{ text: '', run: null, trouble: null }} strip={createRef()} acts={given} onOpen={() => undefined} onOpenNew={() => undefined} />
    </IntlProvider>,
  );
  return given;
}
const tab = (name = 'Quotes') => screen.getByRole('tab', { name });
const openMenu = (row: string) => {
  fireEvent.click(tab());
  fireEvent.click(screen.getByRole('menuitem', { name: row }));
};
const press = (name: string) => act(async () => screen.getByRole('button', { name }).click());

afterEach(cleanup);

it('opens under the job on screen alone, and never from a double click that opened the job', () => {
  show();
  expect(tab().getAttribute('aria-expanded')).toBe('false');
  expect(tab('Refunds').hasAttribute('aria-haspopup')).toBe(false);
  fireEvent.click(tab(), { detail: 2 });
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(tab());
  expect(screen.getByRole('menu')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: words.name.press }));
  fireEvent.click(tab());
  expect(tab().getAttribute('aria-expanded')).toBe('false');
});

it('is not offered on a job whose file cannot be read', () => {
  show({ file: 'unreadable' });
  fireEvent.click(tab());
  expect(screen.queryByRole('menu')).toBeNull();
  expect(tab().hasAttribute('aria-haspopup')).toBe(false);
});

it('leaves by Escape with the focus on the tab, and by a press elsewhere, with nothing changed', () => {
  const acts = show();
  openMenu(words.name.press);
  fireEvent.change(screen.getByLabelText(words.name.label), { target: { value: 'Orders' } });
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(tab().getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(tab());
  openMenu(words.remove.press);
  fireEvent.pointerDown(screen.getByText('elsewhere'));
  expect(tab().getAttribute('aria-expanded')).toBe('false');
  expect(acts.rename).not.toHaveBeenCalled();
  expect(acts.remove).not.toHaveBeenCalled();
});

it('says a refused name under the field, keeps what was typed, and takes the words away at the next letter', async () => {
  const rename = vi.fn(async (_: string, name: string) => (name === 'Refunds' ? words.name.taken : null));
  show({}, { rename });
  openMenu(words.name.press);
  const field = screen.getByLabelText<HTMLInputElement>(words.name.label);
  expect(field.value).toBe('Quotes');
  fireEvent.change(field, { target: { value: 'Refunds' } });
  // A syllable still being put together is no answer yet.
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(rename).not.toHaveBeenCalled();
  await act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));
  expect(screen.getByRole('alert').textContent).toBe(words.name.taken);
  expect(field.value).toBe('Refunds');
  fireEvent.change(field, { target: { value: 'Refunds 2' } });
  expect(screen.queryByRole('alert')).toBeNull();
  await press(words.name.confirm);
  expect(rename).toHaveBeenLastCalledWith('a', 'Refunds 2');
  expect(tab().getAttribute('aria-expanded')).toBe('false');
});

it('says what a removal takes, removes only what stood as it asked, and stays when that failed', async () => {
  const [seen, now] = [Promise.resolve({ text: 'x' }), Promise.resolve({ text: 'y' })];
  const remove = vi.fn(async () => 'No.' as string | null);
  show({ rules: null, sentence: 'Write quotes', cases: [newCase(1, 'x')] }, { lookAt: vi.fn(() => now).mockReturnValueOnce(seen), remove });
  openMenu(words.remove.press);
  const question = screen.getByRole('alertdialog');
  expect(question.textContent).toContain(words.remove.wordsAndResults);
  expect(question.textContent).toContain('q.md');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: words.cancel }));
  await press(words.remove.confirm);
  expect(remove).toHaveBeenCalledWith('a', seen);
  expect(screen.getByRole('alert').textContent).toBe('No.');
  // The refusal shows the file as it stands now, so the next yes is about that one.
  remove.mockResolvedValue(null);
  await press(words.remove.confirm);
  expect(remove).toHaveBeenLastCalledWith('a', now);
  expect(tab().getAttribute('aria-expanded')).toBe('false');
});
