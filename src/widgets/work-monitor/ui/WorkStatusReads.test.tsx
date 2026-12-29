import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import en from '../../../../messages/en/workStatus.json';
import { sessionListLine } from '../model/session-list-line';

import { WorkStatusReads } from './WorkStatusReads';

const { idle, sessions } = en;
const said = (...line: Parameters<typeof sessionListLine>) => {
  render(
    <IntlProvider locale="en" messages={{ workStatus: en }}>
      <WorkStatusReads line={sessionListLine(...line)} choices={{ names: true, steps: true, words: true, pulse: true, load: true }} />
    </IntlProvider>,
  );
  fireEvent.click(screen.getByTestId('work-status-reads-open'));
  return screen.getByTestId('work-status-session-list-now');
};

afterEach(cleanup);

it('blames no program for a switch or an ask that Atlas could not get through', () => {
  const line = said('atlasFailed');
  expect(line).toHaveTextContent(sessions.reason.atlasFailed);
  expect(line).not.toHaveTextContent('ended with an error');
  expect(line).toHaveTextContent(sessions.fallback);
});

it('says to open Atlas again once it reads the programs no more, and promises no other try', () => {
  const line = said('refused', true);
  expect(line).toHaveTextContent(idle.stoppedBody);
  expect(line).not.toHaveTextContent('tries again');
});

it('promises another try while Atlas still reads the programs', () => {
  expect(said('refused')).toHaveTextContent(idle.unreadBody);
});
