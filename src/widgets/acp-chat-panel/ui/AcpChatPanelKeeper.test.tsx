import { act, cleanup, render } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { folderHolder } from '@/shared/lib/agent-chat/folder-holds';

import { keptPanels } from '../model/kept-panels';
import { leaveRequests } from '../model/left-request';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

/** A body that starts its request's turn unless told not to, then throws when asked. */
const body = vi.hoisted(() => ({ crash: () => {}, sends: true }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('./AcpChatPanelBody', () => ({
  HeldChatPanelBody: () => null,
  HolderUnknown: () => null,
  AcpChatPanelBody: (props: { onOpeningRequestSent?: (nonce: number) => void }) => {
    const [broken, setBroken] = useState(false);
    const { onOpeningRequestSent } = props;
    useEffect(() => {
      body.crash = () => setBroken(true);
      if (body.sends) onOpeningRequestSent?.(7);
    }, [onOpeningRequestSent]);
    if (broken) throw new Error('render crash');
    return <p>body drawn</p>;
  },
}));

afterEach(() => {
  cleanup();
  keptPanels.reset();
  body.sends = true;
  vi.restoreAllMocks();
});

it('gives nothing back when a panel throws after its request was sent and the host still passes it', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const unsent = vi.fn();
  render(<AcpChatPanelKeeper />);
  let node!: HTMLDivElement;
  await act(async () => {
    node = keptPanels.seat('map:a', {
      runtimeId: 'claude', runtimeLabel: 'Claude', vaultRoot: '/a', resumeLatest: false,
      openingRequest: { text: 'find', nonce: 7 }, onOpeningRequestUnsent: unsent,
    });
    document.body.appendChild(node);
  });
  await vi.waitFor(() => expect(node).toHaveTextContent('body drawn'));
  await act(async () => body.crash());
  expect(node).not.toHaveTextContent('body drawn');
  expect(unsent).not.toHaveBeenCalled();
  node.remove();
});

it('gives back a request it had yet to send when a panel throws, begins no run for it and lets go of the folder', async () => {
  body.sends = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<AcpChatPanelKeeper />);
  const props = { runtimeId: 'claude', runtimeLabel: 'Claude', vaultRoot: '/a', resumeLatest: false, parksTurns: 'chosen' as const, openingRequest: { text: 'find', nonce: 8 } };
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
