import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import en from '../../../../../messages/en.json';
import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import { ANSWER_GUARD_MS } from '../ask/use-answer-guard';
import type { ListRow } from '../sessions/list-layout';
import { ElsewhereStage } from './ElsewhereStage';

const ask: RunningAsk = { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: { words: ['ls'], full: 'ls', description: null, scriptLines: null, kind: null }, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: true, folder: null, sinceMs: 0 };
const asking = { ...sessionOf(1, { group: 'needsYou', state: 'asks', ask }), group: 'needsYou' } as ListRow;
const goesOn = { ...sessionOf(1, { state: 'working', ask: null }), group: 'working' } as ListRow;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('says what came of an answer after its request has left, until the next one asks', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  const drawn = (session: ListRow) => <IntlProvider locale="en" messages={en}><ElsewhereStage monitor={monitorOf()} session={session} /></IntlProvider>;
  const { rerender } = render(drawn(asking));
  vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
  const allow = screen.getByTestId('running-ask-allow');
  fireEvent.pointerDown(allow);
  fireEvent.click(allow);
  rerender(drawn(goesOn));
  expect(screen.getByTestId('work-answered')).toHaveTextContent(en.acpChat.permission.answered.allow);
  rerender(drawn(asking));
  expect(screen.queryByTestId('work-answered')).toBeNull();
});
