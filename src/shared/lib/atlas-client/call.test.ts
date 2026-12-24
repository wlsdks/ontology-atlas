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
  expect(await ask()).toMatchObject({ kind: 'failed', failure: { code: 'bridge-broken' } });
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
