import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/shared/ui';

import messages from '../../../../messages/ko.json';
import { newCase, newWork, type JobWork } from '../model/job-work';
import { NO_FIRST } from '../model/teach-folder';
import type { JobActs } from '../model/use-job-acts';
import { JobTabs } from './JobTabs';

const words = messages.teachAi;

function show(over: Partial<JobWork> = {}, acts: Partial<JobActs> = {}) {
  const given = { rename: vi.fn(async () => null as string | null), link: vi.fn(async () => null as string | null), lookAt: vi.fn(() => null), remove: vi.fn(async () => null as string | null), ...acts };
  const works = [{ ...newWork('a', 'Quotes', 'q.md'), ...over }, newWork('b', 'Refunds', 'r.md')];
  const onCopy = vi.fn();
  const strip = createRef<HTMLDivElement>();
  const page = (open: string) => (
    <IntlProvider locale="ko" messages={messages}>
     <ToastProvider>
      <button type="button">elsewhere</button>
      <JobTabs works={works} open={open} isAdding={false} first={NO_FIRST} strip={strip} acts={given} onCopy={onCopy} onOpen={() => undefined} onOpenNew={() => undefined} />
     </ToastProvider>
    </IntlProvider>
  );
  const { rerender } = render(page('a'));
  return { ...given, onCopy, goTo: (open: string) => rerender(page(open)) };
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
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: words.copy.press }));
  fireEvent.click(tab());
  expect(tab().getAttribute('aria-expanded')).toBe('false');
});

it('is not offered on a job whose file cannot be read', () => {
  show({ file: 'unreadable' });
  fireEvent.click(tab());
  expect(screen.queryByRole('menu')).toBeNull();
  expect(tab().hasAttribute('aria-haspopup')).toBe(false);
});

it('copies the rules of a job that has a file and goes back to its tab, and offers no copy of one without', () => {
  const { onCopy } = show();
  openMenu(words.copy.press);
  expect(onCopy).toHaveBeenCalledWith('q.md');
  expect(tab().getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(tab());
  cleanup();
  show({ jobPath: null });
  fireEvent.click(tab());
  expect(screen.queryByRole('menuitem', { name: words.copy.press })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: words.name.press }));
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
  const unread = { line: 9, text: '## 2. A teammate', reason: 'number-used-twice' as const };
  show({ rules: { jobPath: 'q.md', name: 'Quotes', rules: [], notRead: [unread] }, sentence: 'Write quotes', cases: [newCase(1, 'x')] }, { lookAt: vi.fn(() => now).mockReturnValueOnce(seen), remove });
  openMenu(words.remove.press);
  const question = screen.getByRole('alertdialog');
  expect(question.textContent).toContain(words.remove.wordsAndResults);
  expect(question.textContent).toContain('q.md');
  expect(document.getElementById(question.getAttribute('aria-describedby')!)!.textContent).toContain(words.remove.unread.replace('{count}', '1'));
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

it('leaves the focus where a person went meanwhile, and still says why nothing was removed', async () => {
  for (const why of [null, 'No.']) {
    let answer: (why: string | null) => void = () => undefined;
    const { goTo } = show({}, { remove: () => new Promise((resolve) => { answer = resolve; }) });
    openMenu(words.remove.press);
    await press(words.remove.confirm);
    goTo('b');
    screen.getByText('elsewhere').focus();
    await act(async () => answer(why));
    expect(document.activeElement).toBe(screen.getByText('elsewhere'));
    if (why) expect(await screen.findByText(why)).toBeTruthy();
    cleanup();
  }
});

it('lets a job go from its work in one press, and offers that to no other job', () => {
  const work = { path: 'organization/work/quotes', title: 'Quotes for shops' };
  const link = vi.fn(async () => null);
  show({ work }, { link });
  fireEvent.click(tab());
  const row = screen.getByTestId('teach-unlink');
  expect(row.textContent).toBe(`${words.jobs.unlink}${work.title}`);
  fireEvent.click(row);
  expect(link.mock.calls).toEqual([['a', null]]);
  expect(document.activeElement).toBe(tab());
  cleanup();
  show();
  fireEvent.click(tab());
  expect(screen.queryByTestId('teach-unlink')).toBeNull();
});
