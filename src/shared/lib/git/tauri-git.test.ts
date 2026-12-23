import { afterEach, describe, expect, it, vi } from 'vitest';

import incomingFixture from '../../../../tests/fixtures/git-screen/git_incoming.json';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import {
  gitChangedFileCount,
  gitDiff,
  gitInit,
  gitSetRemote,
  gitErrorMessage,
  gitHistory,
  gitLastFetch,
  gitPull,
  gitPushOnly,
  gitPushSkipsHook,
  gitStatus,
} from './tauri-git';

afterEach(() => {
  tauriApiMock.runtimeAvailable = false;
  tauriApiMock.invoke.mockReset();
});

describe('tauri git bridge', () => {
  it('answers null outside the app: every wrapper returns null with zero invokes', async () => {
    expect(await gitStatus('/v')).toBeNull();
    expect(await gitLastFetch('/v')).toBeNull();
    expect(await gitPushSkipsHook('/v')).toBe(false);
    expect(await gitChangedFileCount('/v')).toBeNull();
    expect(await gitHistory('/v')).toBeNull();
    expect(await gitDiff('/v')).toBeNull();
    expect(await gitPull('/v')).toBeNull();
    expect(await gitPushOnly('/v', 'main', 'abc', 'origin/main', false)).toBeNull();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });

  it('binds a push-only request to the displayed branch, commit and upstream', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue({ pushed: true, upstreamSet: true });
    await gitPushOnly('/v', 'main', 'abc', 'origin/main', false);
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_push_only', {
      vaultPath: '/v', expectedBranch: 'main', expectedHead: 'abc',
      expectedUpstream: 'origin/main', setUpstream: false,
    });
  });

  it('invokes git_status with the camelCase vaultPath arg', async () => {
    tauriApiMock.runtimeAvailable = true;
    const result = {
      initialized: true,
      repoRoot: '/repo',
      branch: 'main',
      upstream: 'origin/main',
      changedCount: 2,
      stagedOutsideVault: [],
    };
    tauriApiMock.invoke.mockResolvedValue(result);
    expect(await gitStatus('/repo/vault')).toEqual(result);
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_status', { vaultPath: '/repo/vault' });
  });

  it('takes one fact each from the larger answers the bar asks for', async () => {
    tauriApiMock.runtimeAvailable = true;
    const answers: Record<string, unknown> = {
      git_incoming: incomingFixture[0].answer,
      git_repository_changes: { rows: [], hooks: { commit: false, prePush: true } },
      git_changed_file_count: 30,
    };
    tauriApiMock.invoke.mockImplementation(async (command: string) => answers[command]);
    expect(await gitLastFetch('/v')).toBe(incomingFixture[0].answer.lastCheck);
    expect(await gitPushSkipsHook('/v')).toBe(true);
    expect(await gitChangedFileCount('/v')).toBe(30);
    for (const command of Object.keys(answers)) {
      expect(tauriApiMock.invoke).toHaveBeenCalledWith(command, { vaultPath: '/v' });
    }
  });

  it('answers null, not zero, while Git cannot count the changed files', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue(null);
    expect(await gitChangedFileCount('/v')).toBeNull();
  });

  it('invokes git_history with the default limit of 10 and no document scope', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue([]);
    await gitHistory('/v');
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_history', { vaultPath: '/v', limit: 10, path: null });
  });

  it('scopes git_history to one document when a path is given', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue([]);
    await gitHistory('/v', 13, 'domains/orders.md');
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_history', {
      vaultPath: '/v',
      limit: 13,
      path: 'domains/orders.md',
    });
  });

  it('invokes git_diff and git_pull with the vault path', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue({});
    await gitDiff('/v');
    await gitDiff('/v', { includePatch: false });
    await gitPull('/v');
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_diff', { vaultPath: '/v', includePatch: true });
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_diff', { vaultPath: '/v', includePatch: false });
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_pull', { vaultPath: '/v' });
  });

  it('answers a folder in no repository with null, and still rejects any other failure of git_diff', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockRejectedValue('git-repo-missing');
    await expect(gitDiff('/v')).resolves.toBeNull();
    for (const failure of ['git-not-runnable: No such file or directory', 'git-repo-missing: fatal: bad config line 1 in file .git/config']) {
      tauriApiMock.invoke.mockRejectedValue(failure);
      await expect(gitDiff('/v')).rejects.toBe(failure);
    }
  });

  it('propagates the Rust Err(String) rejection to the caller', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockRejectedValue('이 vault 는 git 저장소 안에 있지 않아요.');
    await expect(gitDiff('/v')).rejects.toBe('이 vault 는 git 저장소 안에 있지 않아요.');
  });
});

describe('gitInit · gitSetRemote (writes only after a user click)', () => {
  it('both are null without the bridge, so the web never fails silently', async () => {
    tauriApiMock.runtimeAvailable = false;
    expect(await gitInit('/v')).toBeNull();
    expect(await gitSetRemote('/v', 'git@github.com:me/repo.git')).toBeNull();
    expect(tauriApiMock.invoke).not.toHaveBeenCalled();
  });

  it('pins the Rust command names and argument shapes', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue({});
    await gitInit('/v');
    await gitSetRemote('/v', 'git@github.com:me/repo.git');
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_init', { vaultPath: '/v' });
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_set_remote', {
      vaultPath: '/v',
      url: 'git@github.com:me/repo.git',
    });
  });

  it('passes the input through as typed, without tidying or guessing the address', async () => {
    // Trust charter: we never suggest, correct, or auto-detect a remote URL.
    // Normalisation is `validate_remote_url`'s job in Rust; the bridge only
    // passes the value through.
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockResolvedValue({});
    await gitSetRemote('/v', '  https://example.com/r.git ');
    expect(tauriApiMock.invoke).toHaveBeenCalledWith('git_set_remote', {
      vaultPath: '/v',
      url: '  https://example.com/r.git ',
    });
  });
});

describe('gitErrorMessage', () => {
  it('passes strings through (Rust Err payload)', () => {
    expect(gitErrorMessage('커밋이 거부됐어요')).toBe('커밋이 거부됐어요');
  });

  it('unwraps Error objects and stringifies unknowns', () => {
    expect(gitErrorMessage(new Error('boom'))).toBe('boom');
    expect(gitErrorMessage(42)).toBe('42');
  });
});
