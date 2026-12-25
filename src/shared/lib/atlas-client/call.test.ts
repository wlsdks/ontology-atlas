import { beforeEach, expect, it, vi } from 'vitest';

import { call } from './call';

const native = vi.hoisted(() => ({ invoke: vi.fn(), report: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => native.report }));

const ask = () => call('work_status_fingerprint', { repositoryPath: '/private/folder' });

beforeEach(() => {
  native.invoke.mockReset();
  native.report.mockReset().mockResolvedValue(undefined);
});

it('writes a call the app never heard to the app log once, by its name alone', async () => {
  native.invoke.mockRejectedValue('command not found, asked with /private/folder');
  expect(await ask(), '[R-PAGE-4] a rejection is a reply').toMatchObject({ kind: 'failed', failure: { code: 'bridge-broken' } });
  await ask();
  expect(native.report).toHaveBeenCalledTimes(1);
  expect(native.report.mock.calls[0]).toEqual(['log_webview_error', expect.objectContaining({ message: 'bridge-broken: work_status_fingerprint', stack: null })]);
});

it('writes no failure Rust gave, which its own log holds', async () => {
  const failure = { code: 'atlas-defect', class: 'defect', retry: { kind: 'never' } };
  native.invoke.mockRejectedValue(failure);
  expect(await ask()).toEqual({ kind: 'failed', failure });
  expect(native.report).not.toHaveBeenCalled();
});

it('compares a failure only with the codes its operation can give', async () => {
  native.invoke.mockRejectedValue({ code: 'sent-log-changed', class: 'changed', retry: { kind: 'never' } });
  const reply = await call('vault_sent_log', { vaultPath: '/private/folder' });
  if (reply.kind === 'ok') throw new Error('the read was refused');
  const { code } = reply.failure;
  expect(code === 'sent-log-changed' || code === 'deadline-passed' || code === 'bridge-broken').toBe(true);
  // @ts-expect-error a misspelt code
  expect(code === 'sent-log-chagned').toBe(false);
  // @ts-expect-error the code of another operation
  expect(code === 'vault-record-unreadable').toBe(false);

  const status = await ask();
  if (status.kind === 'ok') throw new Error('the read was refused');
  // @ts-expect-error an operation with no failure of its own gives only the codes every one can
  expect(status.failure.code === 'vault-missing').toBe(false);
});
