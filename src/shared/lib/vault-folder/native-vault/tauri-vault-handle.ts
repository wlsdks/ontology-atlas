import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { readStrictUtf8Text } from '../strict-utf8-text';
import { changedOnDiskErrorOf } from './changed-on-disk';
import { unstampTauriVaultBytes, type TauriTextFile, type TauriVaultEntry } from './tauri-vault-files';
import { getTauriInvoke, type TauriInvoke } from './tauri-vault-runtime';

type WritableChunk = string | Blob | ArrayBuffer | ArrayBufferView;

function joinRelative(base: string, child: string): string {
  return [base, child].filter(Boolean).join('/');
}

function basename(path: string): string {
  const normalized = path.replace(/\/+$/, '');
  return normalized.slice(normalized.lastIndexOf('/') + 1) || normalized;
}

function mimeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'application/octet-stream';
}

/**
 * The app writes text, so bytes are written only when they are UTF-8: a copy of a file that is not
 * would otherwise land with replacement characters where its bytes were.
 */
async function chunkToText(chunk: WritableChunk, path: string): Promise<string> {
  if (typeof chunk === 'string') return chunk;
  return readStrictUtf8Text(chunk instanceof Blob ? chunk : new Blob([chunk as BlobPart]), path);
}

class TauriWritableFileStream {
  private content = '';
  private readonly rootPath: string;
  private readonly relativePath: string;
  private readonly invoke: TauriInvoke;
  private readonly file: TauriFileHandle;

  constructor(rootPath: string, relativePath: string, invoke: TauriInvoke, file: TauriFileHandle) {
    this.rootPath = rootPath;
    this.relativePath = relativePath;
    this.invoke = invoke;
    this.file = file;
  }

  async write(chunk: WritableChunk): Promise<void> {
    this.content += await chunkToText(chunk, this.relativePath);
  }

  /**
   * The save carries the `lastModified` of this handle's latest read or save, whichever came last,
   * and Rust refuses it when the file is another version at the moment of the rename: a writer's
   * own check of the time before it writes cannot see a write that lands in between, and a second
   * save without a read between would otherwise erase an edit made after the first. A refusal
   * throws `ChangedOnDiskError` and keeps the stamp, so only a new read lets the save through.
   */
  async close(): Promise<void> {
    const expectedLastModified = this.file.knownStamp();
    let published: unknown;
    try {
      published = await this.invoke('write_vault_text_file', {
        rootPath: this.rootPath,
        relativePath: this.relativePath,
        content: this.content,
        ...(expectedLastModified === null ? {} : { expectedLastModified }),
      });
    } catch (error) {
      throw changedOnDiskErrorOf(error, this.relativePath) ?? error;
    }
    this.file.noteStamp(typeof published === 'number' ? published : null);
  }
}

class TauriFileHandle {
  readonly kind = 'file';
  readonly name: string;
  private readonly rootPath: string;
  private readonly relativePath: string;
  private readonly invoke: TauriInvoke;
  /** The `lastModified` of the version this handle last read or wrote; `null` before either. */
  private stamp: number | null;

  constructor(rootPath: string, relativePath: string, invoke: TauriInvoke, stamp: number | null = null) {
    this.rootPath = rootPath;
    this.relativePath = relativePath;
    this.invoke = invoke;
    this.name = basename(relativePath);
    this.stamp = stamp;
  }

  /** The stamp the next save is checked against. */
  knownStamp(): number | null {
    return this.stamp;
  }

  noteStamp(stamp: number | null): void {
    this.stamp = stamp;
  }

  /**
   * A `File` holds bytes, as a browser's does. Markdown is read as text first; the text read refuses
   * bytes that are not UTF-8, so those are read as they are and the reader decides: a writer refuses
   * them (`readStrictUtf8Text`), the vault decodes them as a browser would, and one such file never
   * fails a whole folder. Any other failure of the text read is the answer.
   */
  async getFile(): Promise<File> {
    if (!this.name.endsWith('.md')) return this.readBytes(mimeForPath(this.relativePath));
    let file: TauriTextFile;
    try {
      file = await this.invoke<TauriTextFile>('read_vault_text_file', {
        rootPath: this.rootPath,
        relativePath: this.relativePath,
      });
    } catch (textError) {
      if (failureCodeOf(textError) !== 'not-utf8') throw textError;
      return this.readBytes('text/markdown');
    }
    this.stamp = file.lastModified;
    return new File([file.text], this.name, {
      type: 'text/markdown',
      lastModified: file.lastModified,
    });
  }

  private async readBytes(type: string): Promise<File> {
    const { bytes, lastModified } = unstampTauriVaultBytes(
      await this.invoke<ArrayBuffer>('read_vault_binary_file', {
        rootPath: this.rootPath,
        relativePath: this.relativePath,
      }),
    );
    this.stamp = lastModified;
    return new File([bytes], this.name, { type, lastModified });
  }

  async createWritable(): Promise<TauriWritableFileStream> {
    return new TauriWritableFileStream(this.rootPath, this.relativePath, this.invoke, this);
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }
}

class TauriDirectoryHandle {
  readonly kind = 'directory';
  readonly name: string;
  readonly rootPath: string;
  private readonly relativePath: string;
  private readonly invoke: TauriInvoke;

  constructor(rootPath: string, relativePath: string, invoke: TauriInvoke) {
    this.rootPath = rootPath;
    this.relativePath = relativePath;
    this.invoke = invoke;
    this.name = relativePath ? basename(relativePath) : basename(rootPath);
  }

  async *entries(): AsyncIterableIterator<
    [string, FileSystemFileHandle | FileSystemDirectoryHandle]
  > {
    const entries = await this.invoke<TauriVaultEntry[]>('list_vault_directory', {
      rootPath: this.rootPath,
      relativePath: this.relativePath,
    });
    for (const entry of entries) {
      const path = joinRelative(this.relativePath, entry.name);
      if (entry.kind === 'directory') {
        yield [
          entry.name,
          new TauriDirectoryHandle(this.rootPath, path, this.invoke) as unknown as FileSystemDirectoryHandle,
        ];
      } else {
        yield [
          entry.name,
          new TauriFileHandle(this.rootPath, path, this.invoke) as unknown as FileSystemFileHandle,
        ];
      }
    }
  }

  async *values(): AsyncIterableIterator<FileSystemFileHandle | FileSystemDirectoryHandle> {
    for await (const [, handle] of this.entries()) {
      yield handle;
    }
  }

  async getFileHandle(
    name: string,
    options: { create?: boolean } = {},
  ): Promise<FileSystemFileHandle> {
    const relativePath = joinRelative(this.relativePath, name);
    if (options.create) {
      const exists = await this.invoke<boolean>('vault_path_exists', {
        rootPath: this.rootPath,
        relativePath,
        kind: 'file',
      });
      if (!exists) {
        const created = await this.invoke('write_vault_text_file', {
          rootPath: this.rootPath,
          relativePath,
          content: '',
        });
        // The empty file just made is the version the first save replaces.
        return new TauriFileHandle(
          this.rootPath,
          relativePath,
          this.invoke,
          typeof created === 'number' ? created : null,
        ) as unknown as FileSystemFileHandle;
      }
    } else {
      const exists = await this.invoke<boolean>('vault_path_exists', {
        rootPath: this.rootPath,
        relativePath,
        kind: 'file',
      });
      if (!exists) {
        throw new DOMException(`File not found: ${relativePath}`, 'NotFoundError');
      }
    }
    return new TauriFileHandle(
      this.rootPath,
      relativePath,
      this.invoke,
    ) as unknown as FileSystemFileHandle;
  }

  async getDirectoryHandle(
    name: string,
    options: { create?: boolean } = {},
  ): Promise<FileSystemDirectoryHandle> {
    const relativePath = joinRelative(this.relativePath, name);
    if (options.create) {
      await this.invoke('ensure_vault_directory', {
        rootPath: this.rootPath,
        relativePath,
      });
    } else {
      const exists = await this.invoke<boolean>('vault_path_exists', {
        rootPath: this.rootPath,
        relativePath,
        kind: 'directory',
      });
      if (!exists) {
        throw new DOMException(`Directory not found: ${relativePath}`, 'NotFoundError');
      }
    }
    return new TauriDirectoryHandle(
      this.rootPath,
      relativePath,
      this.invoke,
    ) as unknown as FileSystemDirectoryHandle;
  }

  /** A file below this folder by path, without the per-folder existence checks `getFileHandle` makes. */
  fileAt(relativePath: string): FileSystemFileHandle {
    return new TauriFileHandle(
      this.rootPath,
      joinRelative(this.relativePath, relativePath),
      this.invoke,
    ) as unknown as FileSystemFileHandle;
  }

  async removeEntry(name: string, options: { recursive?: boolean } = {}): Promise<void> {
    await this.invoke('remove_vault_entry', {
      rootPath: this.rootPath,
      relativePath: joinRelative(this.relativePath, name),
      recursive: options.recursive ?? false,
    });
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }
}

export function createTauriVaultHandle(rootPath: string): FileSystemDirectoryHandle {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Tauri vault runtime is not available.');
  }
  return new TauriDirectoryHandle(rootPath, '', invoke) as unknown as FileSystemDirectoryHandle;
}

/**
 * A handle for a path the native watcher reported, in one step instead of one existence round trip
 * per folder; `null` for a web handle. Reads and writes through it still pass Rust's scope checks.
 */
export function tauriVaultFileHandleAt(
  root: FileSystemDirectoryHandle,
  relativePath: string,
): FileSystemFileHandle | null {
  return root instanceof TauriDirectoryHandle ? root.fileAt(relativePath) : null;
}
