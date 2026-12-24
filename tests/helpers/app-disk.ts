import { vi } from 'vitest';

import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import type { SaveOver } from '@/shared/lib/vault-folder/native-vault/vault-edit-protocol';

import { invokeOf, type OperationFakes } from './fake-operations';
import { recordFakes } from './record-fakes';
import { saveConflict } from './save-conflict';
import { askTextCommand } from './text-commands';

/**
 * A folder in memory behind the app's own file commands, which answer as `src-tauri/src/vault` does:
 * a write or a removal that does not hold what it states is refused with the conflict sentence. The
 * page reaches it through its real handle, and a test plays the other program that writes the same
 * files: an agent, an editor, a sync client. Call `vi.unstubAllGlobals()` after each test.
 */
export interface AppDisk {
  /** The app's own handle of the folder. */
  folder: FileSystemDirectoryHandle;
  /** The commands asked so far, in order, with the path each one names. */
  calls: { command: string; path: string; args: Record<string, unknown> }[];
  paths(): string[];
  /** A file's text, or `undefined` while there is none. */
  text(path: string): string | undefined;
  bytes(path: string): Uint8Array | undefined;
  /** A write by another program. The file's time moves on, unless it comes within the same tick of the clock. */
  write(path: string, content: string | Uint8Array, sameTick?: boolean): void;
  remove(path: string): void;
  /** Asks `hook` right before each command is answered: the moment another program may have written. */
  before(hook: ((call: { command: string; path: string }) => void) | null): void;
}

const ROOT = '/vault';
const COLLECTIONS = '.ontology-atlas/library-collections.json';
const ANALYSES = '.ontology-atlas/analyses';
const MIB = 1024 * 1024;
const MAX_ANALYSIS_RECORD_BYTES = 2_000_000;

/** `fakes` answers an operation in place of the record the folder holds. */
export function openAppDisk(files: Record<string, string | Uint8Array> = {}, fakes: OperationFakes = {}): AppDisk {
  const held = new Map<string, { bytes: Uint8Array; modifiedMs: number }>();
  let clock = 1_790_000_000_000;
  const write = (path: string, content: string | Uint8Array, sameTick = false) => {
    if (!sameTick) clock += 1_000;
    const modifiedMs = (sameTick && held.get(path)?.modifiedMs) || clock;
    held.set(path, { bytes: typeof content === 'string' ? new TextEncoder().encode(content) : content, modifiedMs });
  };
  for (const [path, content] of Object.entries(files)) write(path, content);

  const folders = new Set<string>();
  const isFolder = (path: string) => path === '' || folders.has(path) || [...held.keys()].some((file) => file.startsWith(`${path}/`));
  const find = (path: string) => {
    const file = held.get(path);
    if (!file) throw new Error('No such file or directory (os error 2)');
    return file;
  };
  const calls: AppDisk['calls'] = [];
  let hook: Parameters<AppDisk['before']>[0] = null;

  const answer = (command: string, path: string, args: Record<string, unknown>): unknown => {
    const file = held.get(path) ?? null;
    switch (command) {
      case 'vault_path_exists':
        return args.kind === 'directory' ? isFolder(path) : file !== null;
      case 'ensure_vault_directory':
        folders.add(path);
        return null;
      case 'list_vault_directory': {
        const prefix = path === '' ? '' : `${path}/`;
        const names = new Map<string, 'file' | 'directory'>();
        for (const name of [...held.keys()].filter((name) => name.startsWith(prefix))) {
          const [first, ...rest] = name.slice(prefix.length).split('/');
          names.set(first, rest.length > 0 ? 'directory' : 'file');
        }
        return [...names].map(([name, kind]) => ({ name, kind }));
      }
      case 'read_vault_text_file': {
        const { bytes, modifiedMs } = find(path);
        try {
          return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), lastModified: modifiedMs };
        } catch {
          throw new Error('stream did not contain valid UTF-8');
        }
      }
      case 'read_vault_binary_file': {
        const { bytes, modifiedMs } = find(path);
        const stamped = new Uint8Array(8 + bytes.length);
        new DataView(stamped.buffer).setBigUint64(0, BigInt(modifiedMs), true);
        stamped.set(bytes, 8);
        return stamped.buffer;
      }
      case 'create_vault_text_file':
        if (file) return false;
        write(path, String(args.content));
        return true;
      case 'write_vault_text_file':
      case 'remove_vault_entry': {
        const conflict = saveConflict(path, args.over as SaveOver, file);
        if (conflict) throw conflict;
        if (command === 'write_vault_text_file') write(path, String(args.content));
        else held.delete(path);
        return null;
      }
      case 'read_note_texts':
        return askTextCommand(command, args);
      case 'vault_edit_check_text':
        return args.text;
      // src-tauri/src/vault/library_collections.rs:read_library_collections
      case 'read_library_collections': {
        const saved = held.get(COLLECTIONS);
        if (!saved) return null;
        if (saved.bytes.length > MIB) throw new Error('collection preferences exceed the 1 MiB limit');
        return new TextDecoder().decode(saved.bytes);
      }
      // src-tauri/src/vault/library_collections.rs:write_library_collections_blocking
      case 'write_library_collections': {
        const content = String(args.content);
        if (new TextEncoder().encode(content).length > MIB) throw new Error('library collection preferences exceed the 1 MiB limit');
        const saved = held.get(COLLECTIONS);
        const current = saved ? new TextDecoder().decode(saved.bytes) : null;
        if (current !== (args.expectedContent ?? null)) return { written: false, currentContent: current };
        write(COLLECTIONS, content);
        return { written: true, currentContent: content };
      }
      // src-tauri/src/analysis_archive.rs:read_analysis_record_text
      case 'read_analysis_record_text': {
        const { bytes } = find(`${ANALYSES}/${String(args.fileName)}`);
        if (bytes.length > MAX_ANALYSIS_RECORD_BYTES) throw new Error('analysis record is not a bounded regular file');
        return new TextDecoder().decode(bytes);
      }
      default:
        throw new Error(`unexpected command: ${command}`);
    }
  };
  const recordText = (path: string) => {
    const file = held.get(path);
    return file && new TextDecoder().decode(file.bytes);
  };
  const reads = invokeOf({ ...recordFakes(recordText), ...fakes }, (command, args) => answer(command, String((args as { relativePath?: string }).relativePath ?? ''), args as Record<string, unknown>));
  const invoke = async (command: string, args: Record<string, unknown> = {}) => {
    const path = String(args.relativePath ?? '');
    hook?.({ command, path });
    calls.push({ command, path, args });
    return reads(command, args);
  };
  if (typeof window === 'undefined') vi.stubGlobal('window', globalThis);
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });

  return {
    folder: createTauriVaultHandle(ROOT),
    calls,
    paths: () => [...held.keys()].sort(),
    text: (path) => {
      const file = held.get(path);
      return file && new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.bytes);
    },
    bytes: (path) => held.get(path)?.bytes,
    write,
    remove: (path) => void held.delete(path),
    before: (next) => {
      hook = next;
    },
  };
}
