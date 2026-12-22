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

  it.each([
    ['a command ran', { beyond: true }, en.workCard.turn.beyond.replace('{agent}', 'Claude Agent')],
    ['a write was cut off', { partial: ['wiki/a.md'] }, en.workCard.turn.partial.replace('{file}', 'wiki/a')],
  ])('never says only that no file was written when %s', (_name, facts, sentence) => {
    expect(detailOf(facts)).toBe(sentence);
  });
});
