import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import type { CodeReach } from '@/shared/lib/open-vault/tree-facts-protocol';
import { noteOpenedProject, openedProjectOf } from '@/shared/lib/vault-folder/project-vault-dir';

const app = vi.hoisted(() => ({ answers: new Map<string, unknown>() }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/open-vault/tauri-open-vault-tree-facts')>()),
  readCodeReach: async (vaultPath: string) => {
    const answer = app.answers.get(vaultPath);
    if (!answer) throw new Error('folder-unreadable');
    return answer;
  },
}));

import { useConnectedCode } from './use-connected-code';

const MAP = '/code/shop/atlas';
const says = (vaultPath: string, answer: CodeReach) => app.answers.set(vaultPath, answer);

async function codeOf(vaultPath: string) {
  const view = renderHook(({ path }) => useConnectedCode(path), { initialProps: { path: vaultPath } });
  await act(async () => {});
  return view;
}

beforeEach(() => {
  app.answers.clear();
  noteOpenedProject(MAP, null);
});

it('says what the app answers and claims nothing without an answer', async () => {
  for (const code of ['connected', 'out-of-reach', 'none', 'unknown'] as const) {
    says(MAP, { projectRoot: null, code, finalizedAt: null });
    expect((await codeOf(MAP)).result.current).toBe(code);
  }
  expect((await codeOf('/unread')).result.current).toBe('unknown');
});

it('asks again when code is connected, and notes the project the person opened by it', async () => {
  says(MAP, { projectRoot: null, code: 'none', finalizedAt: null });
  const { result } = await codeOf(MAP);
  expect([result.current, openedProjectOf(MAP)]).toEqual(['none', null]);

  says(MAP, { projectRoot: '/code/shop', code: 'connected', finalizedAt: null });
  await act(async () => { lookAtGitAgain(); });
  expect([result.current, openedProjectOf(MAP)]).toEqual(['connected', '/code/shop']);
});

it('never shows one folder the answer of another', async () => {
  says(MAP, { projectRoot: '/code/shop', code: 'connected', finalizedAt: null });
  const { result, rerender } = await codeOf(MAP);
  rerender({ path: '/notes' });
  expect(result.current).toBe('unknown');
});
