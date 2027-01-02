import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  gone: vi.fn(async (): Promise<Array<{ projectSlug: string }>> => []),
  recordStatus: 'ok',
  scan: vi.fn(),
  scanOwn: vi.fn(),
}));

vi.mock('@/shared/lib/project-source/tauri-agent-file-scan', () => ({ scanAgentFiles: mocks.scan, scanOwnAgentFiles: mocks.scanOwn }));

vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: (handle: FileSystemDirectoryHandle) => ({
    list: (slug: string) => mocks.list(handle, slug),
    read: async () => ({ status: mocks.recordStatus, bindings: [], gone: await mocks.gone() }),
  }),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  listTauriVaultEntries: vi.fn(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { root?: string } | null) => handle?.root ?? null,
}));

import { codedFailure } from '@/shared/lib/failures/failure-code';
import type { AgentFileScan } from '@/shared/lib/project-source/agent-file-scan-protocol';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';

import { useHarnessReport } from './use-harness-report';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function handle(root: string): FileSystemDirectoryHandle {
  return { root } as unknown as FileSystemDirectoryHandle;
}

const binding = (rootPath: string) => ({ status: 'ok', bindings: [{ rootPath }] });

/** A repository with no agent files, as the app's scan states one. */
const EMPTY_SCAN: AgentFileScan = {
  files: [],
  hookGroups: [],
  checkScripts: [],
  declarations: [],
  gitHooks: [],
  workflows: [],
  checkPrograms: null,
  topLevelFolders: [],
  skipped: [],
};

describe('useHarnessReport request identity', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders reading immediately for a supported request while its source binding resolves', () => {
    mocks.list.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useHarnessReport(handle('/vault'), ['project']));
    expect(result.current).toEqual({ status: 'loading', sourceRoot: '', progress: null });
  });

  it('takes in a file changed while the page stands open, and never blanks the report for it', async () => {
    mocks.list.mockResolvedValue(binding('/repo'));
    mocks.scan.mockResolvedValue(EMPTY_SCAN);
    const source = handle('/vault');
    const seen: string[] = [];
    const { result } = renderHook(() => {
      const state = useHarnessReport(source, ['project']);
      seen.push(state.status);
      return state;
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const first = result.current;
    seen.length = 0;

    act(() => { lookAtGitAgain(); });
    await waitFor(() => expect(mocks.scan).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(result.current).toBe(first);

    mocks.scan.mockResolvedValue({ ...EMPTY_SCAN, topLevelFolders: ['docs'] });
    act(() => { lookAtGitAgain(); });
    await waitFor(() => expect(result.current).not.toBe(first));
    expect(new Set(seen)).toEqual(new Set(['ready']));
  });

  it('starts no second scan while one is running, and one more once it ends', async () => {
    mocks.list.mockResolvedValue(binding('/repo'));
    const slow = deferred<AgentFileScan>();
    mocks.scan.mockReturnValueOnce(slow.promise).mockResolvedValue({ ...EMPTY_SCAN, topLevelFolders: ['docs'] });
    const source = handle('/vault');
    const { result } = renderHook(() => useHarnessReport(source, ['project']));
    await waitFor(() => expect(mocks.scan).toHaveBeenCalledTimes(1));

    act(() => { lookAtGitAgain(); });
    act(() => { lookAtGitAgain(); });
    await act(async () => {});
    expect(mocks.scan).toHaveBeenCalledTimes(1);

    await act(async () => { slow.resolve(EMPTY_SCAN); });
    await waitFor(() => expect(result.current).toMatchObject({ report: { topLevelFolders: ['docs'] } }));
    expect(mocks.scan).toHaveBeenCalledTimes(2);
  });

  it('hides a ready result immediately when project or reload identity changes', async () => {
    mocks.list.mockResolvedValue(binding('/repo'));
    mocks.scan.mockResolvedValue(EMPTY_SCAN);
    const source = handle('/vault');
    const { result, rerender } = renderHook(
      ({ projects, reload }) => useHarnessReport(source, projects, reload),
      { initialProps: { projects: ['a'], reload: 0 } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));

    rerender({ projects: ['b'], reload: 0 });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ projects: ['b'], reload: 1 });
    expect(result.current.status).toBe('loading');
  });

  it('does not commit a source resolution from the previous handle', async () => {
    const oldBinding = deferred<ReturnType<typeof binding>>();
    mocks.list.mockImplementation((current: FileSystemDirectoryHandle) =>
      (current as unknown as { root: string }).root === '/old'
        ? oldBinding.promise
        : Promise.resolve(binding('/new-repo')),
    );
    mocks.scan.mockResolvedValue(EMPTY_SCAN);
    const oldHandle = handle('/old');
    const newHandle = handle('/new');
    const { result, rerender } = renderHook(
      ({ current }) => useHarnessReport(current, ['project']),
      { initialProps: { current: oldHandle } },
    );
    rerender({ current: newHandle });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.status === 'ready' && result.current.sourceRoot).toBe('/new-repo');

    await act(async () => oldBinding.resolve(binding('/old-repo')));
    expect(result.current.status === 'ready' && result.current.sourceRoot).toBe('/new-repo');
  });

  it('asks for the project opened around a map with no project concept, and names no connection', async () => {
    mocks.scan.mockResolvedValue(EMPTY_SCAN);
    const vault = handle('/shop/atlas');
    const { result } = renderHook(() => useHarnessReport(vault, []));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(mocks.scan).toHaveBeenCalledWith('/shop/atlas', null, expect.any(Function));
    expect(result.current).toMatchObject({ sourceRoot: '', projectSlug: '' });
  });

  it('has nothing to read where no project was opened around the map', async () => {
    mocks.scan.mockRejectedValue(codedFailure('harness-no-opened-project'));
    const vault = handle('/notes');
    const { result } = renderHook(() => useHarnessReport(vault, []));
    await waitFor(() => expect(result.current).toEqual({ status: 'no-source', goneProject: null }));
  });

  it.each(['malformed', 'newer', 'unavailable'])('says a %s connection record was not read when the map holds no project', async (status) => {
    mocks.recordStatus = status;
    const vault = handle('/shop/atlas');
    const { result } = renderHook(() => useHarnessReport(vault, []));
    await waitFor(() => expect(result.current).toMatchObject({ status: 'failed', code: 'harness-binding-unreadable' }));
    expect(mocks.scan).not.toHaveBeenCalled();
    mocks.recordStatus = 'ok';
  });

  it('leaves a project without a connection to the connect offer', async () => {
    mocks.list.mockResolvedValue({ status: 'ok', bindings: [] });
    const vault = handle('/shop/atlas');
    const { result } = renderHook(() => useHarnessReport(vault, ['shop']));
    await waitFor(() => expect(result.current.status).toBe('no-source'));
    expect(mocks.scan).not.toHaveBeenCalled();
    expect(mocks.scanOwn, 'an empty record says no folder may be read').not.toHaveBeenCalled();
  });

  it('keeps the answer when a progress message lands after it', async () => {
    mocks.list.mockResolvedValue(binding('/repo'));
    let late: (progress: unknown) => void = () => {};
    mocks.scan.mockImplementation(async (_vault: string, _slug: string, onProgress: (progress: unknown) => void) => {
      late = onProgress;
      return EMPTY_SCAN;
    });
    const vault = handle('/vault');
    const { result } = renderHook(() => useHarnessReport(vault, ['project']));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => late({ stage: 'hooks', done: 1, total: 2 }));
    expect(result.current.status).toBe('ready');
  });

  it('carries a refused read to the screen as a failure with its code', async () => {
    mocks.list.mockResolvedValue(binding('/repo'));
    mocks.scan.mockRejectedValue(codedFailure('source-root-not-granted', '.: source-root-not-granted'));
    const vault = handle('/repo/docs');
    const { result } = renderHook(() => useHarnessReport(vault, ['project']));
    await waitFor(() => expect(result.current.status).toBe('failed'));
    expect(result.current).toMatchObject({ sourceRoot: '/repo', code: 'source-root-not-granted' });
  });

  it('scans through the project binding, never a raw path', async () => {
    mocks.list.mockImplementation(async (_handle: FileSystemDirectoryHandle, slug: string) =>
      slug === 'two' ? binding('/repo') : { status: 'ok', bindings: [{ rootPath: '/repo' }, { rootPath: '/repo' }] },
    );
    mocks.scan.mockResolvedValue(EMPTY_SCAN);
    const vault = handle('/repo/docs');
    const { result } = renderHook(() => useHarnessReport(vault, ['one', 'two']));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(mocks.scan).toHaveBeenCalledWith('/repo/docs', 'two', expect.any(Function));
    expect(JSON.stringify(mocks.scan.mock.calls)).not.toContain('"/repo"');
  });

  it('resolves to no source when no project has exactly one binding on the root', async () => {
    mocks.list.mockResolvedValue({ status: 'ok', bindings: [{ rootPath: '/repo' }, { rootPath: '/repo' }] });
    const vault = handle('/repo/docs');
    const { result } = renderHook(() => useHarnessReport(vault, ['one']));
    await waitFor(() => expect(result.current.status).toBe('no-source'));
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it.each([
    ['damaged', async () => ({ status: 'malformed', bindings: [] })],
    ['not readable', async () => ({ status: 'unavailable', bindings: [] })],
    ["a newer Atlas's", async () => ({ status: 'newer', bindings: [] })],
    ['refused by the app', () => Promise.reject(new Error('vault-root-not-granted'))],
  ])('says the connection record was not read when it is %s, instead of no source', async (_what, answer) => {
    mocks.list.mockImplementation(answer);
    const vault = handle('/repo/docs');
    const { result } = renderHook(() => useHarnessReport(vault, ['one']));
    await waitFor(() => expect(result.current.status).not.toBe('loading'));
    expect(result.current).toMatchObject({ status: 'failed', sourceRoot: '', code: 'harness-binding-unreadable' });
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  describe('a map with a project that never recorded a code folder', () => {
    beforeEach(() => {
      mocks.recordStatus = 'missing';
      mocks.list.mockResolvedValue({ status: 'missing', bindings: [] });
      return () => { mocks.recordStatus = 'ok'; };
    });

    it('reads the agent files of its own folder', async () => {
      mocks.scanOwn.mockResolvedValue({ ...EMPTY_SCAN, files: [{ path: 'AGENTS.md', text: '# Map', bytes: 5 }] });
      const vault = handle('/shop/atlas');
      const { result } = renderHook(() => useHarnessReport(vault, ['shop']));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current).toMatchObject({ isOwnFolder: true, sourceRoot: '', projectSlug: '' });
      expect(mocks.scanOwn).toHaveBeenCalledWith('/shop/atlas', expect.any(Function));
      expect(mocks.scan).not.toHaveBeenCalled();
    });

    it('stays on its own folder where a guide there was left unread', async () => {
      mocks.scanOwn.mockResolvedValue({ ...EMPTY_SCAN, skipped: [{ path: 'AGENTS.md', reason: 'in-the-cloud' }] });
      const vault = handle('/shop/atlas');
      const { result } = renderHook(() => useHarnessReport(vault, ['shop']));
      await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', isOwnFolder: true }));
    });

    it.each([
      ['holds no file an agent reads', async () => EMPTY_SCAN],
      ['holds only a link to another folder', async () => ({ ...EMPTY_SCAN, skipped: [{ path: 'shared', reason: 'link' }] })],
      ['is one the app reads nothing in', () => Promise.reject(codedFailure('harness-no-opened-project'))],
    ])('keeps the way to a code folder where the folder %s', async (_what, answer) => {
      mocks.scanOwn.mockImplementation(answer);
      const vault = handle('/shop/atlas');
      const { result } = renderHook(() => useHarnessReport(vault, ['shop']));
      await waitFor(() => expect(result.current).toEqual({ status: 'no-source', goneProject: null }));
    });
  });

  it('names the project whose recorded folder is gone, and scans nothing in its place', async () => {
    mocks.list.mockResolvedValue({ status: 'ok', bindings: [] });
    mocks.gone.mockResolvedValueOnce([{ projectSlug: 'two' }]);
    const vault = handle('/repo/atlas');
    const { result } = renderHook(() => useHarnessReport(vault, ['one', 'two']));
    await waitFor(() => expect(result.current).toEqual({ status: 'no-source', goneProject: 'two' }));
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it('keeps a request with no folder unsupported', () => {
    expect(renderHook(() => useHarnessReport(null, [])).result.current.status).toBe('unsupported');
  });
});
