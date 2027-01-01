import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import { waitFor } from '@/tests/helpers/wait-for';

import en from '../../../../messages/en.json';

import { MaskedWords } from './masked-words';
import { WordsOnShow } from './words-on-show';

const answer = (shown: string, original?: string) => (
  <MaskedWords shown={shown} original={original}>{(text, showOriginal) => <div data-testid="answer"><p>{text}</p>{showOriginal}</div>}</MaskedWords>
);
const words = () => screen.getAllByTestId('answer').map((one) => one.querySelector('p')!.textContent);
const presses = () => screen.queryAllByRole('button', { name: 'Show original' });

/** Two answers in a panel that stays mounted from one screen to the next. */
async function openPanel() {
  const root = createRootRoute({
    component: () => <IntlProvider locale="en" messages={en}>{answer('TOKEN=••••', 'TOKEN=abc123')}{answer('KEY=••••', 'KEY=def456')}</IntlProvider>,
    notFoundComponent: () => null,
  });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/en/library/'] }) });
  await act(async () => { render(<RouterProvider router={router} />); });
  const go = (address: string) => act(async () => { router.history.push(address); await router.load(); });
  return { go };
}

it('shows only the pressed answer as it was written, and keeps the place of the keyboard', async () => {
  await openPanel();
  expect(words()).toEqual(['TOKEN=••••', 'KEY=••••']);
  fireEvent.click(presses()[0]!);
  expect(words()).toEqual(['TOKEN=abc123', 'KEY=••••']);
  expect(presses()).toHaveLength(1);
  expect(document.activeElement).toHaveTextContent('Showing the original.');
});

it('masks it again once another screen was opened, and not where the same screen only changed its query', async () => {
  const { go } = await openPanel();
  fireEvent.click(presses()[0]!);
  await go('/en/library/?page=wiki%2Fa');
  expect(words()).toEqual(['TOKEN=abc123', 'KEY=••••']);
  await go('/en/git/');
  expect(words()).toEqual(['TOKEN=••••', 'KEY=••••']);
  await go('/en/library/');
  expect(words()).toEqual(['TOKEN=••••', 'KEY=••••']);
  expect(presses()).toHaveLength(2);
});

it('masks it again once its panel was put away, which stays mounted', () => {
  const panel = (isOnShow: boolean) => <IntlProvider locale="en" messages={en}><WordsOnShow value={isOnShow}>{answer('TOKEN=••••', 'TOKEN=abc123')}</WordsOnShow></IntlProvider>;
  const { rerender } = render(panel(true));
  fireEvent.click(presses()[0]!);
  expect(words()).toEqual(['TOKEN=abc123']);
  rerender(panel(false));
  rerender(panel(true));
  expect(words()).toEqual(['TOKEN=••••']);
  expect(presses()).toHaveLength(1);
});

it('masks what was pressed while the next screen was still loading', async () => {
  let arrive = () => {};
  const loads = new Promise<void>((resolve) => { arrive = resolve; });
  const root = createRootRoute({ component: () => <IntlProvider locale="en" messages={en}>{answer('TOKEN=••••', 'TOKEN=abc123')}</IntlProvider> });
  const [map, git] = [createRoute({ getParentRoute: () => root, path: '/map' }), createRoute({ getParentRoute: () => root, path: '/git', loader: () => loads })];
  const router = createRouter({ routeTree: root.addChildren([map, git]), history: createMemoryHistory({ initialEntries: ['/map'] }) });
  await act(async () => { render(<RouterProvider router={router} />); });
  await act(async () => { void router.navigate({ to: '/git' as never }); });
  fireEvent.click(presses()[0]!);
  expect(words()).toEqual(['TOKEN=abc123']);
  await act(async () => { arrive(); await loads; });
  await waitFor(() => expect(words()).toEqual(['TOKEN=••••']));
});

it.each([['nothing is masked', 'Two dates.', 'Two dates.'], ['nobody said that something is', 'Two dates.', undefined], ['it is not known yet', '', 'TOKEN=abc123']])('offers nothing where %s', (_, shown, original) => {
  render(<IntlProvider locale="en" messages={en}>{answer(shown, original)}</IntlProvider>);
  expect(words()).toEqual([shown]);
  expect(presses()).toHaveLength(0);
});
