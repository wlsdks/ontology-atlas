import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import failures from '../../../../messages/en/failures.json';
import macHandRecord from '../../../../messages/en/macHandRecord.json';
import type { HandRecord, HandStep } from '../contract';
import { MacHandRecord } from './MacHandRecord';

afterEach(cleanup);

function shows(step: Pick<HandStep, 'act' | 'part' | 'became'>) {
  const record: HandRecord = {
    id: 'r1', conversation: 'c1', app: { id: 'com.apple.mail', name: 'Mail' }, startedAt: '2026-12-27T00:00:00.000Z', tookMs: 1, readAt: null, seen: null,
    steps: [{ n: 1, text: null, what: null, ...step }], ending: { kind: 'stopped', sent: step.part },
  };
  render(
    <IntlProvider locale="en" timeZone="UTC" messages={{ macHandRecord, failures }}>
      <MacHandRecord record={record} waiting={null} onGoOn={() => undefined} />
    </IntlProvider>,
  );
  return screen.getByTestId('mac-hand-record').textContent;
}

it('says that an act was done before a stop only when Atlas knows it', () => {
  expect(shows({ act: 'press', part: 'Send', became: 'changed' })).toContain('“Send” had already been pressed.');
  cleanup();
  expect(shows({ act: 'press', part: 'Send', became: 'unknown' })).toContain('“Send” may already have been pressed.');
  cleanup();
  expect(shows({ act: 'open', part: 'Notes', became: 'sent' })).toContain('“Notes” may already have been opened.');
});
