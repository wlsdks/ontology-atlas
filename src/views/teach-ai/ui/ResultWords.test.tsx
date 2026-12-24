import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IntlProvider } from 'use-intl';

import messages from '../../../../messages/ko.json';
import { newCase, newWork } from '../model/job-work';
import { ResultWords } from './ResultWords';
import { RunSeconds } from './RunStatus';
import { StopButton } from './teach-parts';

/** A real case with one blank to fill in, as it stands behind its label. */
function Result() {
  const [due, setDue] = useState('');
  const filled: Record<string, string> = due ? { 'due day': due } : {};
  const one = { ...newCase(1, 'x'), result: { used: [], rules: [], text: 'Due: [[due day]]', ends: { 'due day': 'fill' as const }, questions: [], doubt: null }, filled };
  return <ResultWords work={{ ...newWork('a', 'Quotes', 'q.md'), cases: [one] }} one={one} at={null} panel={null} onAsk={() => undefined} onFill={(_, words) => setDue(words)} />;
}
const show = (ui: React.ReactNode) => render(<IntlProvider locale="ko" messages={messages}>{ui}</IntlProvider>);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps the words of a filled blank on Enter, takes the typing back on Escape, and gives the focus back to the blank', () => {
  show(<Result />);
  const blank = () => screen.getByRole('button');
  const type = (words: string, key: string) => {
    fireEvent.click(blank());
    fireEvent.change(screen.getByRole('textbox'), { target: { value: words } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key });
    expect(document.activeElement).toBe(blank());
  };
  expect(blank()).toHaveAccessibleName('due day');
  expect(blank()).toHaveTextContent(messages.teachAi.results.fillIn);
  type('Friday', 'Enter');
  expect(blank()).toHaveTextContent('Friday');
  expect(blank()).toHaveAccessibleName('due day: Friday');
  type('Monday', 'Escape');
  expect(blank()).toHaveTextContent('Friday');
});

it('takes no press of Stop in the moment it appears', () => {
  const onStop = vi.fn();
  show(<StopButton onStop={onStop} />);
  fireEvent.click(screen.getByRole('button'));
  expect(onStop).not.toHaveBeenCalled();
  vi.advanceTimersByTime(600);
  fireEvent.click(screen.getByRole('button'));
  expect(onStop).toHaveBeenCalledOnce();
});

it('counts every second of a run', () => {
  const { container } = show(<RunSeconds run={{ startedAt: Date.now(), caseAt: Date.now(), downloadedMb: null, cases: [1], queue: [], isFirst: false }} progress={{ done: 0, of: 1 }} />);
  const seen = [0, 1000, 1000].map((ms) => {
    act(() => void vi.advanceTimersByTime(ms));
    return /\d+/u.exec(container.textContent ?? '')?.[0];
  });
  expect(seen).toEqual(['1', '2', '3']);
});

it('shows an answer whole under the line of its blank, once, and says in the blank that it was given', () => {
  const words = 'Tax is included.';
  const one = { ...newCase(1, 'x'), result: { used: [], rules: [], text: 'Tax: [[tax]]\nTotal, [[tax]] and all\nBye', ends: { tax: 'decide' as const }, questions: [], doubt: null }, given: { tax: words } };
  show(<ResultWords work={{ ...newWork('a', 'Quotes', 'q.md'), cases: [one] }} one={one} at={null} panel={null} onAsk={() => undefined} onFill={() => undefined} />);
  const answer = screen.getByTestId('teach-given');
  expect(answer).toHaveTextContent(words);
  expect(answer.previousElementSibling).toHaveTextContent(`Tax: ${messages.teachAi.results.answered}`);
  expect(answer.nextElementSibling).toHaveTextContent('Total, tax and all');
});
