import { act, cleanup, render } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

/** A body that starts its request's turn, then throws when asked. */
const body = vi.hoisted(() => ({ crash: () => {} }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('./AcpChatPanel', () => ({
  AcpChatPanelBody: (props: { onOpeningRequestSent?: (nonce: number) => void }) => {
    const [broken, setBroken] = useState(false);
    const { onOpeningRequestSent } = props;
    useEffect(() => {
      body.crash = () => setBroken(true);
      onOpeningRequestSent?.(7);
    }, [onOpeningRequestSent]);
    if (broken) throw new Error('render crash');
    return <p>body drawn</p>;
  },
}));

afterEach(() => {
  cleanup();
  keptPanels.reset();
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
