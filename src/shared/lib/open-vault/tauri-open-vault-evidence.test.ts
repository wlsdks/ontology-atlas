import { beforeEach, expect, it, vi } from 'vitest';

import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { conceptsOfFilesInOpenVault } from './tauri-open-vault-evidence';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const capability = (path: string) => `---\nkind: capability\ntitle: T\npath: ${path}\n---\n`;
const AT = { openId: 1, revision: 1 };

let folder: HeldVaultThroughRust;

beforeEach(async () => {
  folder = await heldVaultThroughRust({ 'capabilities/pay.md': capability('src/features/pay/pay.ts'), 'capabilities/ship.md': capability('src/features/ship/ship.ts') });
  api.invoke.mockReset();
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
});

it('says which concept holds each file of a tool call, in one question', async () => {
  const paths = ['/repository/src/features/pay/pay.ts', 'src/features/pay/form.ts', '../src/features/pay/pay.ts', '/elsewhere/pay.ts', 'capabilities/ship.md'];
  await expect(conceptsOfFilesInOpenVault(AT, 0, paths, null)).resolves.toEqual([
    { concept: 'capability:pay', fit: 'exact' },
    { concept: 'capability:pay', fit: 'near' },
    null,
    null,
    { concept: 'capability:ship', fit: 'exact' },
  ]);
  await expect(conceptsOfFilesInOpenVault(AT, 0, ['../pay/pay.ts'], '/repository/src/features/cart')).resolves.toEqual([{ concept: 'capability:pay', fit: 'exact' }]);
  expect(api.invoke).toHaveBeenCalledTimes(2);
});
