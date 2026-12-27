import { act, renderHook } from '@testing-library/react';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { useHeldPromptGivenBack } from './use-held-prompt-given-back';

const said = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', async (original) => ({ ...await original<typeof import('@/shared/ui')>(), useToast: () => said }));

beforeEach(() => said.show.mockReset());

/** The map as it takes a request another screen queued: the refs first, then the render that shows it held. */
const held = (prompt: string | null, mode: 'send' | 'draft' = 'send') => renderHook(() => {
  const promptRef = useRef<string | null>(null);
  const modeRef = useRef(mode);
  const vaultRootRef = useRef<string | null>(null);
  const [waits, setWaits] = useState(false);
  useEffect(() => {
    promptRef.current = prompt;
    setWaits(prompt !== null);
  }, []);
  return useHeldPromptGivenBack({ held: waits, promptRef, modeRef, vaultRootRef, nameOf: (text) => `“${text}”` });
}, { wrapper: StrictMode });

it('gives back a request still waiting for its agent as the map goes, not as StrictMode puts the map back', async () => {
  const map = held('Find the owners.');
  await act(async () => {});
  expect(said.show).not.toHaveBeenCalled();
  await act(async () => map.unmount());
  expect(said.show.mock.calls).toEqual([['connectStopped.body', 'error', undefined, { description: '“Find the owners.”' }]]);
});

it('says nothing with no request held, or for a draft nobody sent', async () => {
  const maps = [held(null), held('Find the owners.', 'draft')];
  await act(async () => maps.forEach((map) => map.unmount()));
  expect(said.show).not.toHaveBeenCalled();
});

it('gives a held request back as another takes its place, unless that is the same one pressed again', async () => {
  const [other, same, none] = [held('Find the owners.'), held('Find the owners.'), held('Find the owners.')];
  await act(async () => {});
  other.result.current('Build the first map.');
  same.result.current('Find the owners.');
  none.result.current(null);
  expect(said.show.mock.calls.map(([message]) => message)).toEqual(['requestNotSent.replaced', 'connectStopped.body']);
});
