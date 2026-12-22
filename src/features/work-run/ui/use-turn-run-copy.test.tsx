import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { beginTurnRun, type TurnRun } from '../model/turn-run';
import { useTurnRunCopy } from './use-turn-run-copy';
import type { WorkRunMarks } from './use-work-run-copy';

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>;
const marks: WorkRunMarks = { page: (name) => name, count: (count) => count };

describe('the card of a turn that ended when the folder was switched', () => {
  const run: TurnRun = {
    ...beginTurnRun({ id: 1, folder: 'local:launch', folderName: 'launch', owner: 'o', runtimeId: 'claude-acp', agent: 'Claude Agent', door: 'compile', request: '', startedAt: 1 }),
    phase: 'switched',
  };
  const detailOf = (facts: Partial<TurnRun>) =>
    renderHook(() => useTurnRunCopy({ ...run, ...facts }, null, null, marks), { wrapper }).result.current.detail;

  const note = en.workCard.turn.beyond.replace('{agent}', 'Claude Agent');
  const cut = en.workCard.turn.partial.replace('{file}', 'wiki/a');

  it.each([
    ['a command ran', { beyond: true }, note],
    ['a write did not finish', { partial: ['wiki/a.md'] }, cut],
  ])('names the folder left, then what Atlas does not know, when %s', (_name, facts, sentence) => {
    expect(detailOf(facts)).toBe(`Claude Agent was working in launch. ${sentence}`);
  });

  it('counts the files written there when nothing is left open', () => {
    expect(detailOf({})).toBe('Claude Agent was working in launch. No file was written there before it ended.');
  });
});
