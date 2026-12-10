import { VAULT_SOURCES_DIR } from '@/shared/lib/vault-folder/vault-sources-dir';
import { readFolderContents, type FolderContents } from '@/shared/lib/vault-folder/map-summary/folder-contents';
import type { MapSummaryDoc } from '@/shared/lib/vault-folder/map-summary/map-summary';
import { nativeVaultFingerprint, type NativeVaultStamp } from '@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint';
import { readTauriVaultTextFiles } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import type { NativeVaultTextRead } from '@/shared/lib/vault-folder/vault-text-frames';
import { firstHeading, parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';

/**
 * Past either bound a listed folder is not read while the door waits; its picture comes from its
 * next open instead. Measured 2026-12-10: this repository's `docs/`, 1,480 documents and 6.7 MB,
 * fits, so a large working vault still gets its picture.
 */
export const FOLDER_PICTURE_MAX_DOCUMENTS = 2000;
export const FOLDER_PICTURE_MAX_BYTES = 8 * 1024 * 1024;
/** Documents per bridge call, as the open folder's read batches them (`NATIVE_READ_BATCH`). */
export const FOLDER_PICTURE_READ_BATCH = 64;

/** The native calls one folder's read makes: the walk, then its documents in batches. */
export interface FolderPictureIo {
  /** The app's one vault walk (`vault_fingerprint`): paths and sizes, no file read. */
  walk(rootPath: string): Promise<{ entries: readonly NativeVaultStamp[]; truncated: boolean } | null>;
  readTexts(rootPath: string, relativePaths: readonly string[]): Promise<NativeVaultTextRead[] | null>;
  /** Hands the page a turn between batches, so a read never holds a frame. */
  pause(): Promise<void>;
}

/** What one read cost: bridge calls, documents parsed and bytes the walk listed for them. */
export interface FolderPictureWork {
  nativeCalls: number;
  documents: number;
  bytes: number;
}

export type FolderPictureRead =
  | { outcome: 'read'; contents: FolderContents; work: FolderPictureWork }
  | { outcome: 'over-cap' | 'ungranted' | 'unreachable' | 'stopped'; work: FolderPictureWork };

/** Bound at call time, so a test that stands in for the bridge module is read when called. */
export const nativeFolderPictureIo: FolderPictureIo = {
  walk: (rootPath) => nativeVaultFingerprint(rootPath),
  readTexts: (rootPath, relativePaths) => readTauriVaultTextFiles(rootPath, relativePaths),
  pause: () => new Promise((resolve) => setTimeout(resolve, 0)),
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The documents a full read would parse: Markdown outside `sources/`, which is listed, never read. */
function isReadDocument(relativePath: string): boolean {
  return relativePath.endsWith('.md') && !relativePath.startsWith(`${VAULT_SOURCES_DIR}/`);
}

/**
 * Only what the map and the row need: the slug the path gives, the title the full read would give
 * (frontmatter, else the first heading, else the file name) and the frontmatter. The body is never
 * parsed for links, excerpts or findings.
 */
function documentOf(relativePath: string, text: string | null): MapSummaryDoc {
  const slug = relativePath.normalize('NFC').replace(/\.md$/, '');
  if (text === null) return { slug, frontmatter: {} };
  const { frontmatter, body } = parseFrontmatter(text);
  const title = (typeof frontmatter.title === 'string' && frontmatter.title) || firstHeading(body) || slug.split('/').pop() || slug;
  return { slug, title, frontmatter };
}

/**
 * Reads one listed folder for its counts and map picture through the app's own walk, which already
 * skips hidden and system folders. It checks the size before reading a byte, reads its documents
 * one batch at a time and stops between batches once `stopped()` says so. A folder the app holds no
 * grant for refuses on the native side, and is reported, never asked for.
 */
export async function readFolderPicture(
  rootPath: string,
  { stopped, io = nativeFolderPictureIo }: { stopped: () => boolean; io?: FolderPictureIo },
): Promise<FolderPictureRead> {
  const work: FolderPictureWork = { nativeCalls: 0, documents: 0, bytes: 0 };
  let walked: Awaited<ReturnType<FolderPictureIo['walk']>>;
  try {
    work.nativeCalls += 1;
    walked = await io.walk(rootPath);
  } catch (error) {
    return { outcome: messageOf(error).includes('not-granted') ? 'ungranted' : 'unreachable', work };
  }
  if (stopped()) return { outcome: 'stopped', work };
  if (!walked || !Array.isArray(walked.entries)) return { outcome: 'unreachable', work };
  const documents = walked.entries.filter((entry) => isReadDocument(entry.relativePath));
  const bytes = documents.reduce((sum, entry) => sum + (Number.isFinite(entry.size) ? entry.size : 0), 0);
  if (walked.truncated || documents.length > FOLDER_PICTURE_MAX_DOCUMENTS || bytes > FOLDER_PICTURE_MAX_BYTES) {
    return { outcome: 'over-cap', work };
  }
  work.bytes = bytes;

  const docs: MapSummaryDoc[] = [];
  for (let at = 0; at < documents.length; at += FOLDER_PICTURE_READ_BATCH) {
    const paths = documents.slice(at, at + FOLDER_PICTURE_READ_BATCH).map((entry) => entry.relativePath);
    let reads: NativeVaultTextRead[] | null;
    try {
      work.nativeCalls += 1;
      reads = await io.readTexts(rootPath, paths);
    } catch (error) {
      return { outcome: messageOf(error).includes('not-granted') ? 'ungranted' : 'unreachable', work };
    }
    if (stopped()) return { outcome: 'stopped', work };
    if (!reads) return { outcome: 'unreachable', work };
    const textByPath = new Map(reads.map((read) => [read.relativePath, read.text]));
    // A document the read could not decode still counts; its frontmatter is simply not known.
    for (const path of paths) docs.push(documentOf(path, textByPath.get(path) ?? null));
    work.documents += paths.length;
    await io.pause();
    if (stopped()) return { outcome: 'stopped', work };
  }
  return { outcome: 'read', contents: readFolderContents(docs), work };
}
