/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';

import { installInvoke, resetTauriApiMock } from '../../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { resolveVaultHandle } from './vault-handle';

afterEach(() => resetTauriApiMock(tauriApiMock));

it('finds the map in a picked project from what the app lists, files and folders apart', async () => {
  const project = '/work/todo-shop';
  installInvoke(tauriApiMock, ({ command, args }) => {
    if (command !== 'list_vault_directory') return null;
    if ((args as { rootPath: string }).rootPath === `${project}/atlas`) {
      return [{ name: 'project.md', kind: 'file' }, { name: 'domains', kind: 'directory' }];
    }
    if ((args as { rootPath: string }).rootPath === project) return [{ name: 'package.json', kind: 'file' }, { name: 'atlas', kind: 'directory' }];
    throw new Error('not found');
  });
  const resolved = await resolveVaultHandle(createTauriVaultHandle(project), { detectCodeProject: true });
  expect(resolved.redirectedFrom).toBe(project);
  expect(resolved.codeProjectRoot).toBeNull();
});
