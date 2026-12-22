/** A panel whose body threw sends nothing: what it had yet to send is given back as its screen goes. */
import { act, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { folderHolder, keptPanels } from '../model/kept-panels';
import { leaveRequests } from '../model/left-request';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

const body = vi.hoisted(() => ({ crash: () => {} }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('./AcpChatPanel', () => ({
  AcpChatPanelBody: () => {
    const [broken, setBroken] = useState(false);
    body.crash = () => setBroken(true);
    if (broken) throw new Error('render crash');
    return <p>body drawn</p>;
  },
}));

afterEach(() => keptPanels.reset());

it('gives the request back, begins no run for it and lets go of the folder', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<AcpChatPanelKeeper />);
  const props = { runtimeId: 'claude', runtimeLabel: 'Claude', vaultRoot: '/a', resumeLatest: false, parksTurns: 'chosen' as const, openingRequest: { text: 'find', nonce: 7 } };
  await act(async () => document.body.appendChild(keptPanels.seat('library:/a:claude', props)));
  await vi.waitFor(() => expect(document.body).toHaveTextContent('body drawn'));
  await act(async () => body.crash());
  const begin = vi.fn(() => () => {});
  const giveBack = vi.fn();
  await act(async () => {
    leaveRequests({ keepKey: 'library:/a:claude', request: props.openingRequest, stay: () => ({ props, begin }), giveBack });
    keptPanels.leave('library:/a:claude');
  });
  expect(giveBack.mock.calls.map(([waiting, reason]) => [waiting.text, reason])).toEqual([['find', 'alone']]);
  expect(begin).not.toHaveBeenCalled();
  expect(folderHolder('map:/a:claude', '/a')).toBeNull();
  expect(keptPanels.read()).toEqual([]);
});
