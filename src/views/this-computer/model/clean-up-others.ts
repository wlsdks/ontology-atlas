import type { BuildOutputRead, RepositoryElsewhere } from '@/shared/contract/work-status';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { readBuildOutput } from '@/shared/lib/work-status/tauri-build-output';

import { wholeGb, type ClearableOther } from './clean-up-rows';

/** `unread`: no size came. `otherDisk`: what it frees would not come back to the disk on the page. */
export type OtherSize = { kind: 'unmeasured' | 'measuring' | 'unread' | 'otherDisk' } | { kind: 'measured'; cacheBytes: number; atMs: number; readingId: string };

export interface OtherRepository extends RepositoryElsewhere {
  size: OtherSize;
}

const ASK_MS = 1000;
/** Rust reads one figure at a time, so another ask can take the place of this one. */
const MOST_TRIES = 5;

type Offered = Extract<BuildOutputRead, { kind: 'offered' }>;
/** Ends a reading that nobody waits for any more. */
export interface Wait {
  isOver: boolean;
}

const nextAsk = () => new Promise<void>((next) => { pollAgain(next, ASK_MS); });

async function read(path: string, reads: 'space' | 'output'): Promise<Offered | null> {
  const reply = await readBuildOutput(path, reads);
  return reply.kind === 'ok' && reply.value?.kind === 'offered' ? reply.value : null;
}

/** Until `isDone` of the disk at `path`; `null` where it stopped answering or nobody waits. */
async function readUntil(path: string, isDone: (disk: Offered) => boolean, wait: Wait): Promise<Offered | null> {
  while (!wait.isOver) {
    const disk = await read(path, 'space');
    if (disk === null || isDone(disk)) return disk;
    await nextAsk();
  }
  return null;
}

/** The build cache that can go at `path`, read now; the reading of `shownRoot` is let finish first. */
export async function measureOther(path: string, shownRoot: string, wait: Wait): Promise<OtherSize> {
  const isIdle = (disk: Offered) => !disk.isMeasuring && disk.clearing === null;
  for (let tries = 0; tries < MOST_TRIES && !wait.isOver; tries += 1) {
    const shown = await readUntil(shownRoot, isIdle, wait);
    const before = await readUntil(path, isIdle, wait);
    if (shown === null || before === null) break;
    const askedAtMs = Date.now();
    if ((await read(path, 'output')) === null) break;
    const after = await readUntil(path, isIdle, wait);
    if (after?.figure && Date.parse(after.figure.readAt) >= askedAtMs) return { kind: 'measured', cacheBytes: after.figure.wholeProfileBytes, atMs: askedAtMs, readingId: after.figure.readingId };
  }
  return { kind: wait.isOver ? 'unmeasured' : 'unread' };
}

const rowOf = ({ path, name, shownPath }: OtherRepository, bytes: number, readingId: string): ClearableOther => ({
  readingId, shownPath,
  id: path, planKey: null, name, path, bytes, parts: { cacheBytes: bytes, stayingCacheBytes: 0, nodeModulesBytes: 0, restBytes: 0 }, line: null, server: null, branch: null, lastCommitAtMs: null, isMerged: false,
});

/** The rows of which the press clears the build cache: measured, and 1 GB or more. */
export const clearableOthers = (others: readonly OtherRepository[]): ClearableOther[] =>
  others.flatMap((other) => (other.size.kind === 'measured' && wholeGb(other.size.cacheBytes) > 0 ? [rowOf(other, other.size.cacheBytes, other.size.readingId)] : []));
