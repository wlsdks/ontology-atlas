import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { unstampTauriVaultBytes, type TauriTextFile, type TauriVaultEntry } from './tauri-vault-files';
import { getTauriInvoke, type NativePlace, type PlacedHandle, type TauriInvoke } from './tauri-vault-runtime';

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

class TauriFileHandle implements PlacedHandle {
  readonly kind = 'file';
  readonly name: string;
  private readonly place: NativePlace;

  constructor(rootPath: string, relativePath: string, invoke: TauriInvoke) {
    this.place = { rootPath, relativePath, invoke };
    this.name = basename(relativePath);
  }

  placeOf(): NativePlace {
    return this.place;
  }

  /**
   * A `File` holds bytes, as a browser's does. Markdown is read as text first; the text read refuses
   * bytes that are not UTF-8, so those are read as they are and the reader decides: a writer refuses
   * them (`readStrictUtf8Text`), the vault decodes them as a browser would, and one such file never
   * fails a whole folder. Any other failure of the text read is the answer.
   */
  async getFile(): Promise<File> {
    const { rootPath, relativePath, invoke } = this.place;
    if (!this.name.endsWith('.md')) return this.readBytes(mimeForPath(relativePath));
    let file: TauriTextFile;
    try {
      file = await invoke<TauriTextFile>('read_vault_text_file', { rootPath, relativePath });
    } catch (textError) {
      if (failureCodeOf(textError) !== 'not-utf8') throw textError;
      return this.readBytes('text/markdown');
    }
    return new File([file.text], this.name, {
      type: 'text/markdown',
      lastModified: file.lastModified,
    });
  }

  private async readBytes(type: string): Promise<File> {
    const { rootPath, relativePath, invoke } = this.place;
    const { bytes, lastModified } = unstampTauriVaultBytes(
      await invoke<ArrayBuffer>('read_vault_binary_file', { rootPath, relativePath }),
    );
    return new File([bytes], this.name, { type, lastModified });
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }
}

class TauriDirectoryHandle implements PlacedHandle {
  readonly kind = 'directory';
  readonly name: string;
  readonly rootPath: string;
  private readonly relativePath: string;
  private readonly invoke: TauriInvoke;

  constructor(rootPath: string, relativePath: string, invoke: TauriInvoke, name = basename(relativePath || rootPath)) {
    this.rootPath = rootPath;
    this.relativePath = relativePath;
    this.invoke = invoke;
    this.name = name;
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

  /** Opens a file that is there. A new file is made whole by `createFile`, never opened empty first. */
  async getFileHandle(name: string): Promise<FileSystemFileHandle> {
    const relativePath = joinRelative(this.relativePath, name);
    const exists = await this.invoke<boolean>('vault_path_exists', {
      rootPath: this.rootPath,
      relativePath,
      kind: 'file',
    });
    if (!exists) throw new DOMException(`File not found: ${relativePath}`, 'NotFoundError');
    return this.fileAt(name);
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

  placeOf(name: string): NativePlace {
    return { rootPath: this.rootPath, relativePath: joinRelative(this.relativePath, name), invoke: this.invoke };
  }

  /** A file below this folder by path, without the per-folder existence checks `getFileHandle` makes. */
  fileAt(relativePath: string): FileSystemFileHandle {
    return new TauriFileHandle(
      this.rootPath,
      joinRelative(this.relativePath, relativePath),
      this.invoke,
    ) as unknown as FileSystemFileHandle;
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }
}

/** `name`: what every screen calls the folder, when its own name (`atlas`) would not say which project it is. */
export function createTauriVaultHandle(rootPath: string, name?: string): FileSystemDirectoryHandle {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error('Tauri vault runtime is not available.');
  }
  return new TauriDirectoryHandle(rootPath, '', invoke, name) as unknown as FileSystemDirectoryHandle;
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
