import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';

import { useWordsShown } from './use-words-shown';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: native.invoke }));
beforeEach(() => { native.invoke.mockReset(); });

const TEXTS = ['TOKEN=abc123', 'Two launch dates.'];

it('draws nothing until Rust has answered, and then what it answered', async () => {
  native.invoke.mockImplementation(invokeOf({ talk_words_shown: () => ({ shown: ['TOKEN=••••', null] }) }));
  const { result } = renderHook(() => useWordsShown(TEXTS));
  expect(TEXTS.map(result.current)).toEqual(['', '']);
  await waitFor(() => expect(TEXTS.map(result.current)).toEqual(['TOKEN=••••', 'Two launch dates.']));
});

it('draws a mask and never the words where Rust could not answer', async () => {
  native.invoke.mockRejectedValue(new Error('no such operation'));
  const { result } = renderHook(() => useWordsShown(TEXTS));
  await waitFor(() => expect(TEXTS.map(result.current)).toEqual(['••••', '••••']));
});
