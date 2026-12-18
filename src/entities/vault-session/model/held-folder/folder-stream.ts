import type {
  FolderFailure,
  FolderMessage,
  OpenVaultIdentity,
  RowsPart,
} from '@/shared/lib/open-vault/open-vault-protocol';
import { appliedParts, EMPTY_HELD_LISTS, HeldListsGap, type HeldLists } from './held-lists';

/** What a held open tells the session, each once its rows are whole. */
export interface FolderStreamListener {
  progress(progress: { read: number; total: number }): void;
  /**
   * Rows of a first read still going on: the notes read so far. When no rows arrived before every
   * note was read (a reopen from kept rows, a small folder), the whole folder only settles: drawing
   * it as arriving first would build the screen twice.
   */
  arriving(lists: HeldLists): void;
  /**
   * The rows of a first read once whole, before Rust names them `ready`: the time to make what
   * `settled` will show while Rust readies the folder's names. Optional.
   */
  whole?(lists: HeldLists): void;
  /**
   * The folder at `identity`, whole: after a read, a change, or a folder sent again. `ownWrites`
   * are the slugs whose new version is a save of the app's own.
   */
  settled(lists: HeldLists, identity: OpenVaultIdentity, ownWrites: readonly string[]): void;
  failed(error: FolderFailure): void;
}

type Phase = 'reading' | 'held' | 'resending';

/**
 * Takes one open's messages in the order its channel delivers them and keeps the lists they make.
 * A message of another open is dropped; a change that does not follow the revision held, or that
 * does not fit the lists, asks `resync` for the folder again and waits for it.
 */
export class FolderStream {
  private phase: Phase = 'reading';
  private lists: HeldLists = EMPTY_HELD_LISTS;
  private building: HeldLists = EMPTY_HELD_LISTS;
  private revision = 0;
  private parts: RowsPart[] = [];
  /** Kept through a resync: the folder sent again holds those versions too. */
  private ownWrites: string[] = [];
  private openId: number | null = null;
  /** The last progress of the read counted every note: the rows still to come are the whole folder. */
  private readAll = false;
  /** Rows of this read were shown as arriving. */
  private arrived = false;
  private resyncing = false;
  private closed = false;

  private readonly listener: FolderStreamListener;
  private readonly resync: (openId: number) => void;

  constructor(listener: FolderStreamListener, resync: (openId: number) => void) {
    this.listener = listener;
    this.resync = resync;
  }

  /** Stops hearing this open; a message after this changes nothing. */
  close(): void {
    this.closed = true;
  }

  /** The open's number once Rust named it, from its answer or its first message. */
  identify(openId: number): void {
    this.openId ??= openId;
  }

  take(message: FolderMessage): void {
    if (this.closed) return;
    this.openId ??= message.openId;
    if (message.openId !== this.openId) return;
    try {
      this.apply(message);
    } catch (error) {
      if (!(error instanceof HeldListsGap)) throw error;
      this.askAgain();
    }
  }

  private apply(message: FolderMessage): void {
    switch (message.type) {
      case 'progress':
        if (this.phase !== 'reading') return;
        this.readAll = message.read >= message.total;
        this.listener.progress({ read: message.read, total: message.total });
        return;
      case 'reset':
        this.phase = this.phase === 'reading' ? 'reading' : 'resending';
        this.building = EMPTY_HELD_LISTS;
        this.parts = [];
        this.revision = message.revision;
        this.resyncing = false;
        return;
      case 'rows': {
        if (this.phase === 'held' || this.resyncing) return;
        const whole = this.collect(message);
        if (!whole) return;
        this.building = appliedParts(this.building, whole);
        this.revision = message.revision;
        if (this.phase !== 'reading') return;
        if (!this.readAll || this.arrived) {
          this.arrived = true;
          this.listener.arriving(this.building);
        } else {
          this.listener.whole?.(this.building);
        }
        return;
      }
      case 'ready':
        if (this.phase === 'held' || this.resyncing) return;
        this.phase = 'held';
        this.revision = message.revision;
        this.lists = this.building;
        this.settle(message);
        return;
      case 'changed': {
        if (this.phase !== 'held' || this.resyncing) return;
        const expected = this.parts.length === 0 ? this.revision + 1 : this.revision;
        if (message.revision !== expected) throw new HeldListsGap(`revision ${message.revision} after ${this.revision}`);
        this.revision = message.revision;
        const whole = this.collect(message);
        if (!whole) return;
        this.lists = appliedParts(this.lists, whole);
        this.settle(message);
        return;
      }
      case 'failed':
        this.parts = [];
        this.listener.failed(message.error);
        return;
    }
  }

  private settle({ openId, revision }: FolderMessage): void {
    const ownWrites = this.ownWrites;
    this.ownWrites = [];
    this.listener.settled(this.lists, { openId, revision }, ownWrites);
  }

  /** The parts of one set once its last arrived, in order; `null` before. */
  private collect(part: RowsPart): RowsPart[] | null {
    if (part.part !== this.parts.length + 1 || part.parts < part.part) throw new HeldListsGap(`part ${part.part} of ${part.parts}`);
    this.parts.push(part);
    if (part.ownWrites) this.ownWrites.push(...part.ownWrites);
    if (part.part < part.parts) return null;
    const whole = this.parts;
    this.parts = [];
    return whole;
  }

  private askAgain(): void {
    this.parts = [];
    if (this.resyncing || this.openId === null) return;
    this.resyncing = true;
    this.resync(this.openId);
  }
}
