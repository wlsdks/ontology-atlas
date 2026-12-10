import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const readTauriVaultTextFile = vi.fn();
const readTauriVaultTextFiles = vi.fn();
const readTauriVaultBytes = vi.fn();
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  readTauriVaultTextFile: (...args: unknown[]) => readTauriVaultTextFile(...args),
  readTauriVaultTextFiles: (...args: unknown[]) => readTauriVaultTextFiles(...args),
  readTauriVaultBytes: (...args: unknown[]) => readTauriVaultBytes(...args),
}));

const { createMarkdownReader, mapPooled } = await import('./read-vault-files');

describe('mapPooled', () => {
  /* The reads finish on a fake clock, so the order they finish in is the one each test names, however busy the machine. */
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('returns results in input order however the reads finish', async () => {
    const out = mapPooled([30, 1, 15, 0], 4, async (ms) => {
      await after(ms);
      return ms;
    });
    await vi.runAllTimersAsync();
    expect(await out).toEqual([30, 1, 15, 0]);
  });

  it('never has more reads in flight than the concurrency', async () => {
    let inFlight = 0;
    let peak = 0;
    const done = mapPooled(Array.from({ length: 12 }, (_, i) => i), 3, async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await after(1);
      inFlight -= 1;
    });
    await vi.runAllTimersAsync();
    await done;
    expect(peak).toBe(3);
  });

  it('rejects with the first failure and starts no further read after it', async () => {
    const started: number[] = [];
    const run = expect(
      mapPooled([0, 1, 2, 3, 4, 5], 2, async (item) => {
        started.push(item);
        if (item === 1) throw new Error('read failed');
        await after(20);
        return item;
      }),
    ).rejects.toThrow('read failed');
    await run;
    // Every read already started finishes; none after the failure begins.
    await vi.runAllTimersAsync();
    expect(started).toEqual([0, 1]);
  });

  it('answers an empty list without starting a worker', async () => {
    expect(await mapPooled([], 8, async (item: number) => item)).toEqual([]);
  });
});

describe('createMarkdownReader', () => {
  beforeEach(() => {
    readTauriVaultTextFile.mockReset();
    readTauriVaultTextFiles.mockReset();
    readTauriVaultBytes.mockReset();
  });

  const refused = 'stream did not contain valid UTF-8';
  const legacyBytes = { bytes: Uint8Array.from([0x23, 0x20, 0xb0, 0xe1, 0x0a]), lastModified: 7 };

  function entry(relativePath: string, text: string, lastModified: number) {
    return {
      relativePath,
      kind: 'md' as const,
      handle: { getFile: async () => ({ lastModified, text: async () => text }) } as unknown as FileSystemFileHandle,
    };
  }

  it('reads each file through its handle when there is no native root', async () => {
    const read = createMarkdownReader(null);
    expect(await read([entry('a.md', 'A', 1), entry('b.md', 'B', 2)])).toEqual([
      { text: 'A', lastModified: 1 },
      { text: 'B', lastModified: 2 },
    ]);
    expect(readTauriVaultTextFiles).not.toHaveBeenCalled();
  });

  it('takes a native answer for the file it names and reads the one it does not through the handle', async () => {
    readTauriVaultTextFile.mockResolvedValue(null);
    readTauriVaultTextFiles.mockResolvedValue([
      { relativePath: 'a.md', text: 'native A', lastModified: 10, error: null },
      { relativePath: 'other.md', text: 'wrong file', lastModified: 11, error: null },
    ]);
    const read = createMarkdownReader('/vault');
    expect(await read([entry('a.md', 'A', 1), entry('b.md', 'B', 2)])).toEqual([
      { text: 'native A', lastModified: 10 },
      { text: 'B', lastModified: 2 },
    ]);
  });

  it('reads a document the batch refused as not UTF-8 once more, as bytes, so the batch still answers', async () => {
    readTauriVaultTextFiles.mockResolvedValue([
      { relativePath: 'a.md', text: 'native A', lastModified: 10, error: null },
      { relativePath: 'legacy.md', text: null, lastModified: null, error: refused },
    ]);
    readTauriVaultBytes.mockResolvedValue(legacyBytes);
    const read = createMarkdownReader('/vault');
    expect(await read([entry('a.md', 'A', 1), entry('legacy.md', 'unused', 2)])).toEqual([
      { text: 'native A', lastModified: 10 },
      { text: '# ��\n', lastModified: 7 },
    ]);
    expect(readTauriVaultTextFile).not.toHaveBeenCalled();
    expect(readTauriVaultBytes).toHaveBeenCalledTimes(1);
  });

  it('reads a document the single text read refused as not UTF-8 as bytes, once', async () => {
    readTauriVaultTextFiles.mockRejectedValue(new Error('bridge down'));
    readTauriVaultTextFile.mockRejectedValue(new Error(refused));
    readTauriVaultBytes.mockResolvedValue(legacyBytes);
    const read = createMarkdownReader('/vault');
    expect(await read([entry('legacy.md', 'unused', 2)])).toEqual([{ text: '# ��\n', lastModified: 7 }]);
    expect(readTauriVaultTextFile).toHaveBeenCalledTimes(1);
    expect(readTauriVaultBytes).toHaveBeenCalledTimes(1);
  });

  it('answers any other failure of the native read as it is, with no second read', async () => {
    readTauriVaultTextFiles.mockRejectedValue(new Error('bridge down'));
    readTauriVaultTextFile.mockRejectedValue(new Error('No such file or directory (os error 2)'));
    const read = createMarkdownReader('/vault');
    await expect(read([entry('gone.md', 'unused', 2)])).rejects.toThrow('os error 2');
    expect(readTauriVaultBytes).not.toHaveBeenCalled();
  });

  it('stops asking for batches after one batch call fails', async () => {
    readTauriVaultTextFile.mockResolvedValue(null);
    readTauriVaultTextFiles.mockRejectedValue(new Error('bridge down'));
    const read = createMarkdownReader('/vault');
    expect(await read([entry('a.md', 'A', 1)])).toEqual([{ text: 'A', lastModified: 1 }]);
    expect(await read([entry('b.md', 'B', 2)])).toEqual([{ text: 'B', lastModified: 2 }]);
    expect(readTauriVaultTextFiles).toHaveBeenCalledTimes(1);
  });
});
