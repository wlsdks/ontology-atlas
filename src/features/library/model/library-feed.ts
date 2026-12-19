import type { LibrarySourceRow, VaultSourceFile } from '@/entities/docs-vault';
import { spliced } from '@/entities/vault-session';
import { FILES_PER_HASH_CALL_MAX, type LibraryPage, type LibraryRows, type LibrarySource, type MeasuredSource } from '@/shared/lib/open-vault/library-protocol';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { askOpenVaultLibrary } from '@/shared/lib/open-vault/tauri-open-vault-library';
import { nativeVaultFileHashResults } from '@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint';

/** Paths per native call, so the checking count can move while a large folder is hashed. */
export const SOURCE_HASH_CHUNK = FILES_PER_HASH_CALL_MAX;

/** The longest a measured hash waits before Rust is told; well inside the 2 s the spec allows. */
export const SOURCE_HASH_TELL_MS = 1000;

/** What the Library is read of now. A new one is asked about; an equal one is not. */
export interface LibraryLook {
  at: OpenVaultIdentity;
  /** The folder's own rows of its sources at `at`, which Rust's rows stand beside one for one. */
  files: readonly VaultSourceFile[];
  language: string;
  /** The reader's day: today's count and a date not yet reached change with it. */
  day: string;
  /** The folder on disk; without one nothing is hashed. */
  rootPath: string | null;
}

/** The last answer about the rows: lists keep their array, and rows their object, while nothing in them changed. */
export interface LibraryAnswered {
  at: OpenVaultIdentity;
  language: string;
  /** Grows with every answer, so what else is asked of the Library is asked again. */
  version: number;
  sources: readonly LibrarySourceRow[];
  /** Furniture included. */
  pages: readonly LibraryPage[];
  needsCompile: number;
  progress: LibraryRows['progress'];
  newestPage: string | null;
  newestWrittenUp: string | null;
  /** Measured sha256 by source path; a path absent here was not measured. */
  hashes: ReadonlyMap<string, string>;
}

/** The folder's row of a source with what became of it. */
export function librarySourceRow(file: VaultSourceFile, { citedBy = NONE, ...facts }: LibrarySource): LibrarySourceRow {
  return { ...file, ...facts, citedBy };
}

const NONE: string[] = [];

/**
 * One open folder's Library as Rust answers it. It asks about the newest look, tells Rust the hashes
 * Rust asked for, and asks again while pages are still to be read, so each answer is a change of the
 * last. Kept while the folder is open: a screen that comes back draws the last answer at once, and a
 * file is hashed again only when it changed.
 */
export class LibraryFeed {
  readonly #listeners = new Set<() => void>();
  #answered: LibraryAnswered | null = null;
  #look: LibraryLook | null = null;
  /** The look the last answer, or the last refusal, was about. */
  #lookAnswered: LibraryLook | null = null;

  #base: number | null = null;
  #facts: readonly LibrarySource[] = [];
  #pages: readonly LibraryPage[] = [];
  #rows = new WeakMap<LibrarySource, { file: VaultSourceFile; row: LibrarySourceRow }>();

  /** Every version of a file hashed, by path: what Rust is told again once it forgot. */
  readonly #measured = new Map<string, MeasuredSource>();
  #untold: MeasuredSource[] = [];
  #unmeasured: readonly string[] = [];
  #asking = false;
  #measuring = false;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly answered = (): LibraryAnswered | null => this.#answered;

  look(next: LibraryLook): void {
    const held = this.#look;
    if (held && held.at === next.at && held.files === next.files && held.language === next.language
      && held.day === next.day && held.rootPath === next.rootPath) return;
    this.#look = next;
    void this.#ask();
    void this.#measure();
  }

  /** The screen left: what is out is taken, and nothing more is asked or hashed until it looks again. */
  rest(): void {
    this.#look = null;
  }

  async #ask(): Promise<void> {
    if (this.#asking) return;
    this.#asking = true;
    let isReadingPages = false;
    try {
      for (;;) {
        const look = this.#look;
        if (!look || (look === this.#lookAnswered && this.#untold.length === 0 && !isReadingPages)) return;
        const base = this.#base;
        const told = base === null ? [...this.#measured.values()] : this.#untold;
        this.#untold = [];
        try {
          const reply = await askOpenVaultLibrary(look.at, look.language, { asks: 'rows', base, measured: told });
          if (reply.answers === 'base-forgotten') {
            this.#base = null;
            this.#lookAnswered = null;
            continue;
          }
          isReadingPages = reply.isReadingPages;
          this.#take(look, reply);
        } catch {
          // Most often the folder moved on, and its next look is on its way. The last answer stands until then.
          this.#untold = base === null ? [] : [...told, ...this.#untold];
          if (this.#look === look) return;
          continue;
        }
        this.#lookAnswered = look;
        void this.#measure();
      }
    } finally {
      this.#asking = false;
    }
  }

  #take(look: LibraryLook, reply: LibraryRows): void {
    const facts = this.#base === null ? [] : this.#facts;
    const pages = this.#base === null ? [] : this.#pages;
    // A reply that does not fit what is held throws; the next question starts again.
    this.#base = null;
    this.#facts = spliced(facts, reply.sources);
    if (this.#facts.length !== look.files.length) throw new Error('The sources do not stand beside their files');
    this.#pages = spliced(pages, reply.pages);
    this.#base = reply.answer;
    this.#unmeasured = reply.unmeasured;
    const before = this.#answered;
    this.#answered = {
      at: look.at,
      language: look.language,
      version: (before?.version ?? 0) + 1,
      sources: this.#sourceRows(look.files, before?.sources ?? []),
      pages: this.#pages,
      needsCompile: reply.needsCompile,
      progress: reply.progress,
      newestPage: reply.newestPage,
      newestWrittenUp: reply.newestWrittenUp,
      hashes: this.#hashes(look.files, before?.hashes ?? new Map()),
    };
    for (const listener of this.#listeners) listener();
  }

  #sourceRows(files: readonly VaultSourceFile[], before: readonly LibrarySourceRow[]): readonly LibrarySourceRow[] {
    const rows: LibrarySourceRow[] = [];
    let isSame = before.length === this.#facts.length;
    for (let at = 0; at < this.#facts.length; at += 1) {
      const facts = this.#facts[at]!;
      const file = files[at]!;
      let kept = this.#rows.get(facts);
      if (kept?.file !== file) {
        kept = { file, row: librarySourceRow(file, facts) };
        this.#rows.set(facts, kept);
      }
      isSame &&= before[at] === kept.row;
      rows.push(kept.row);
    }
    return isSame ? before : rows;
  }

  #hashes(files: readonly VaultSourceFile[], before: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
    const hashes = new Map<string, string>();
    let isSame = true;
    for (const { path, mtime } of files) {
      const measured = this.#measured.get(path);
      if (!measured?.sha256 || measured.mtime !== mtime) continue;
      hashes.set(path, measured.sha256);
      isSame &&= before.get(path) === measured.sha256;
    }
    return isSame && hashes.size === before.size ? before : hashes;
  }

  /**
   * Hashes what the last answer named, one run at a time and chunk by chunk, and tells Rust at most
   * once per interval, since each telling redraws every screen the rows feed. A result stands for the
   * version it was read under; a file the call did not answer counts as unreadable, so it is not
   * asked for forever.
   */
  async #measure(): Promise<void> {
    const look = this.#look;
    if (this.#measuring || !look?.rootPath) return;
    const timeOf = new Map(look.files.map((file) => [file.path, file.mtime] as const));
    const queue = this.#unmeasured.filter((path) => timeOf.has(path) && this.#measured.get(path)?.mtime !== timeOf.get(path));
    if (queue.length === 0) return;
    this.#measuring = true;
    let found: MeasuredSource[] = [];
    let toldAt = performance.now();
    const tell = () => {
      for (const one of found) this.#measured.set(one.path, one);
      this.#untold.push(...found);
      found = [];
      toldAt = performance.now();
      void this.#ask();
    };
    try {
      for (let at = 0; at < queue.length && this.#look?.rootPath === look.rootPath; at += SOURCE_HASH_CHUNK) {
        const chunk = queue.slice(at, at + SOURCE_HASH_CHUNK);
        const hashes = await nativeVaultFileHashResults(look.rootPath, chunk);
        if (!hashes) throw new Error('Only the app hashes a file');
        for (const path of chunk) found.push({ path, mtime: timeOf.get(path)!, sha256: hashes.get(path) ?? null });
        if (performance.now() - toldAt >= SOURCE_HASH_TELL_MS) tell();
      }
    } catch {
      // A failed call leaves the rest checking; a later change of the folder asks again.
      this.#unmeasured = [];
    }
    this.#measuring = false;
    if (found.length > 0) tell();
    // What was named while this ran; a look that left or changed meanwhile is read afresh.
    else void this.#measure();
  }
}

let kept: { openId: OpenVaultIdentity['openId']; feed: LibraryFeed } | null = null;

/** The feed of the open folder; another folder's replaces it. */
export function libraryFeedOf({ openId }: OpenVaultIdentity): LibraryFeed {
  if (kept?.openId !== openId) kept = { openId, feed: new LibraryFeed() };
  return kept.feed;
}
