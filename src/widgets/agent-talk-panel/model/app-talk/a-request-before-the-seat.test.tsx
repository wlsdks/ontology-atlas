/** What was asked before the talk's own code had come is said not to be sent, where nobody else will send it. */
import { act, render } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { talkOffer } from '@/tests/helpers/talk-offer';

import { TalkContext, useTalkScreen, type AppTalk } from './talk-context';
import { createTalkScreens, type TalkScreens } from './talk-screens';
import type { AskedBeside, TalkRequest } from './talk-types';

const toast = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', () => ({ useToast: () => toast }));
beforeEach(() => toast.show.mockReset());
const saidOf = () => toast.show.mock.calls.map(([, , , named]) => (named as { description: string }).description);

const held: { request: TalkRequest | null; ask: (request: TalkRequest) => void } = { request: null, ask: () => {} };
function Screen({ folder, asked }: { folder: string; asked: AskedBeside | null }) {
  useTalkScreen(talkOffer(folder, { asked }));
  return null;
}
function Shell({ screens, folder, isOnMap, asked = null }: { screens: TalkScreens; folder: string; isOnMap: boolean; asked?: AskedBeside | null }) {
  const [request, setRequest] = useState<TalkRequest | null>(null);
  Object.assign(held, { request, ask: setRequest });
  const talk = { folder, doors: {}, runtimes: { agentOpeningRequest: request, setAgentOpeningRequest: setRequest, agentRuntime: { id: 'claude' } }, screens } as unknown as AppTalk;
  return <TalkContext.Provider value={talk}>{isOnMap ? <Screen folder={folder} asked={asked} /> : null}</TalkContext.Provider>;
}

it.each([
  ['the person leaves the map', { folder: '/work', isOnMap: false }],
  ['another folder opens', { folder: '/other', isOnMap: true }],
])('is given back in words, and never sent later, when %s', (_, next) => {
  const screens = createTalkScreens();
  const { rerender } = render(<Shell screens={screens} folder="/work" isOnMap />);
  act(() => held.ask({ text: 'Map the code', nonce: Math.random() }));
  expect(saidOf()).toEqual([]);
  rerender(<Shell screens={screens} {...next} />);
  expect(saidOf()).toEqual(['Map the code']);
  expect(held.request).toBeNull();
});

it('gives a question asked beside the talk back to what asked it', () => {
  const asked = { key: 'question:1', label: 'Who refunds?', goesOn: true, refuse: vi.fn(), reports: {} } as unknown as AskedBeside;
  const screens = createTalkScreens();
  const { rerender } = render(<Shell screens={screens} folder="/work" isOnMap asked={asked} />);
  act(() => held.ask({ text: 'You are asked to look', nonce: 31_001 }));
  rerender(<Shell screens={screens} folder="/work" isOnMap={false} />);
  expect(asked.refuse).toHaveBeenCalledExactlyOnceWith(31_001);
  expect(saidOf()).toEqual(['Who refunds?']);
});

it('gives the question back though the talk’s panel stands beside the next screen, whose conversation is another', () => {
  const asked = { key: 'question:2', label: 'Who refunds?', goesOn: true, refuse: vi.fn(), reports: {} } as unknown as AskedBeside;
  const screens = createTalkScreens();
  const { rerender } = render(<Shell screens={screens} folder="/work" isOnMap asked={asked} />);
  act(() => held.ask({ text: 'You are asked to look', nonce: 31_003 }));
  screens.seat();
  rerender(<Shell screens={screens} folder="/work" isOnMap={false} />);
  expect(asked.refuse).toHaveBeenCalledExactlyOnceWith(31_003);
  expect(saidOf()).toEqual(['Who refunds?']);
  expect(held.request).toBeNull();
});

it('is left to the talk once its panel is drawn', () => {
  const screens = createTalkScreens();
  const { rerender } = render(<Shell screens={screens} folder="/work" isOnMap />);
  act(() => held.ask({ text: 'Map the code', nonce: 31_002 }));
  screens.seat();
  rerender(<Shell screens={screens} folder="/work" isOnMap={false} />);
  expect(saidOf()).toEqual([]);
  expect(held.request).not.toBeNull();
});
