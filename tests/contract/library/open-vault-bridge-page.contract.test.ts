import { afterEach, expect, it, vi } from 'vitest';

import { createOpenVaultBridge, type CarriedFile } from '@/tests/helpers/open-vault-bridge';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['whose window is gone', () => vi.stubGlobal('window', undefined)],
  ['that is closed', (page: { closed?: boolean }) => { page.closed = true; }],
])('tells nothing to a page %s', async (_, end) => {
  const page = {};
  vi.stubGlobal('window', page);
  const files = new Map<string, CarriedFile>();
  const write = (path: string, mtimeMs: number) => files.set(path, { mtimeMs, bytes: new TextEncoder().encode('# Note\n') });
  write('a.md', 1_750_000_000_000);
  const bridge = createOpenVaultBridge(() => files);
  const onmessage = vi.fn();
  await bridge.invoke('open_vault_start', { messages: { onmessage } });

  write('b.md', 1_750_000_001_000);
  await bridge.tellChanges();
  const heard = onmessage.mock.calls.length;
  expect(heard).toBeGreaterThan(0);

  end(page);
  write('c.md', 1_750_000_002_000);
  await bridge.tellChanges();
  expect(onmessage).toHaveBeenCalledTimes(heard);
});

it('tells nothing of a folder read for a page that went while it was read', async () => {
  vi.stubGlobal('window', {});
  const bridge = createOpenVaultBridge(() => [['a.md', { mtimeMs: 1_750_000_000_000, bytes: new TextEncoder().encode('# Note\n') }]]);
  const onmessage = vi.fn();
  const opened = bridge.invoke('open_vault_start', { messages: { onmessage } });
  vi.stubGlobal('window', {});
  await opened;
  expect(onmessage).not.toHaveBeenCalled();
});
