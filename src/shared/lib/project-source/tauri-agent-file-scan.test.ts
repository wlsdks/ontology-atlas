import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  isTauri: () => native.tauri,
  Channel: class {
    onmessage: (message: unknown) => void;
    constructor(onmessage: (message: unknown) => void) {
      this.onmessage = onmessage;
    }
  },
}));

import { scanAgentFiles } from './tauri-agent-file-scan';

describe('the app scan of a connected repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.tauri = true;
  });

  it('sends the vault and the project, never a source path, and passes each step on', async () => {
    const steps: unknown[] = [];
    native.invoke.mockImplementation(async (_command: string, args: { progress: { onmessage(step: unknown): void } }) => {
      args.progress.onmessage({ stage: 'roots', done: 1, total: 13 });
      return { files: [] };
    });
    await scanAgentFiles('/repo/docs/ontology', 'projects/storefront', (step) => steps.push(step));
    const [command, args] = native.invoke.mock.calls[0]!;
    expect(command).toBe('scan_agent_files');
    expect(Object.keys(args as object).sort()).toEqual(['ownFolder', 'progress', 'projectSlug', 'vaultPath']);
    expect(args).toMatchObject({ vaultPath: '/repo/docs/ontology', projectSlug: 'projects/storefront', ownFolder: false });
    expect(steps).toEqual([{ stage: 'roots', done: 1, total: 13 }]);
  });

  it('keeps the code the app refused with, and the path it names', async () => {
    native.invoke.mockRejectedValue('harness-binding-changed: .claude/settings.json: harness-binding-changed');
    await expect(scanAgentFiles('/v', 'p', () => {})).rejects.toMatchObject({
      code: 'harness-binding-changed',
      detail: '.claude/settings.json: harness-binding-changed',
    });
    native.invoke.mockRejectedValue('source-root-not-granted');
    await expect(scanAgentFiles('/v', 'p', () => {})).rejects.toMatchObject({ code: 'source-root-not-granted', detail: null });
  });

  it('refuses outside the app instead of reporting an empty harness', async () => {
    native.tauri = false;
    await expect(scanAgentFiles('/v', 'p', () => {})).rejects.toMatchObject({ code: 'harness-bridge-unavailable' });
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
