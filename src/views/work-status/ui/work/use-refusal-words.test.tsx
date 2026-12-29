import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import type { StartAnswer } from '@/shared/lib/started-work/started-work-link';

import en from '../../../../../messages/en.json';
import { useRefusalWords } from './use-refusal-words';

type WithoutAgent = Extract<StartAnswer, { is: 'withoutAgent' }>['why'];

/** `ended` is the person's own End, of which nothing is said. */
const REASONS: { [Is in Exclude<WithoutAgent['is'], 'ended'>]: Extract<WithoutAgent, { is: Is }> } = {
  tooManyTerminals: { is: 'tooManyTerminals', most: 64 },
  noTerminal: { is: 'noTerminal', reason: 'no pty' },
  unknownProgramFile: { is: 'unknownProgramFile', file: 'C:\\tools\\claude.cmd' },
  account: { is: 'account', why: { is: 'notListed' } },
  rules: { is: 'rules', version: 2, why: 'noRoom' },
  notGranted: { is: 'notGranted' },
  noRepository: { is: 'noRepository' },
  folderGone: { is: 'folderGone' },
  folderMoved: { is: 'folderMoved', to: '/code/elsewhere' },
  folderReplaced: { is: 'folderReplaced' },
  folderUnfinished: { is: 'folderUnfinished' },
  folderUnknown: { is: 'folderUnknown' },
};

it('has words of its own for every reason a started task has no agent, and points at nothing the line does not show', () => {
  const { result } = renderHook(() => useRefusalWords(), { wrapper: ({ children }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider> });
  const said = Object.values(REASONS).map((why) => result.current(why));
  expect(new Set(said).size).toBe(said.length);
  expect(said).not.toContain(en.workStatus.startWork.fail.other);
  expect(said.filter((words) => /below|this command/i.test(words))).toEqual([]);
  expect(said.join()).toContain('/code/elsewhere');
  expect(said.join()).toContain('C:\\tools\\claude.cmd');
});
