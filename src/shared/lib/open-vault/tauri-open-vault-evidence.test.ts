import { beforeEach, expect, it, vi } from 'vitest';

import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import type { FileReason } from './evidence-protocol';
import { conceptsOfFilesInOpenVault } from './tauri-open-vault-evidence';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const capability = (path: string) => `---\nkind: capability\ntitle: T\npath: ${path}\n---\n`;
const touches = (name: string, reason: FileReason) => ({ kind: 'touches', marks: [{ concept: `capability:${name}`, note: `capabilities/${name}`, reason }] });
const AT = { openId: 1, revision: 1 };

let folder: HeldVaultThroughRust;

beforeEach(async () => {
  folder = await heldVaultThroughRust({ 'capabilities/pay.md': capability('src/features/pay/pay.ts'), 'capabilities/ship.md': capability('src/features/ship/ship.ts') });
  api.invoke.mockReset();
  api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
});

it('says which concepts each file of a tool call touches and why, in one question', async () => {
  const paths = ['/repository/src/features/pay/pay.ts', 'src/features/pay/form.ts', '../src/features/pay/pay.ts', '/elsewhere/pay.ts', 'capabilities/ship.md'];
  await expect(conceptsOfFilesInOpenVault(AT, 0, paths, null)).resolves.toEqual([
    touches('pay', { kind: 'path' }),
    touches('pay', { kind: 'near', folder: 'src/features/pay' }),
    { kind: 'not-looked-at', why: 'no-path' },
    { kind: 'not-looked-at', why: 'outside-code' },
    touches('ship', { kind: 'document' }),
  ]);
  await expect(conceptsOfFilesInOpenVault(AT, 0, ['../pay/pay.ts'], '/repository/src/features/cart')).resolves.toEqual([touches('pay', { kind: 'path' })]);
  expect(api.invoke).toHaveBeenCalledTimes(2);
});
