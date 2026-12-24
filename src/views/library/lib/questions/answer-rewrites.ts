import type { AnswerRefreshSnapshot } from '@/features/library';
import type { AnswerReview } from '@/shared/lib/open-vault/library-protocol';
import type { FailureCopy } from '@/shared/lib/failures/use-failure-sentence';

import type { AnswerDraft } from './answer-draft';

/**
 * Where the rewrite of one saved answer stands. `asks` is what moved when it was asked for, so the
 * screen can say what was read. A failure is copy, never a raw message.
 */
export type AnswerRewrite = { asks: AnswerReview | null } & (
  | { phase: 'writing'; startedAt: number }
  | { phase: 'ready'; startedAt: number; draft: AnswerDraft; saving: boolean; error: FailureCopy | null; /** What it was compared with is another text now, so it can only be written again. */ outdated: boolean }
  | { phase: 'failed'; reason: FailureCopy }
  | { phase: 'stopped' }
);

export interface RewriteTurn {
  slug: string;
  asks: AnswerReview | null;
  startedAt: number;
  writer: string;
  /** Null while the sources are measured, before anything is asked. */
  snapshot: AnswerRefreshSnapshot | null;
}

/** A folder's rewrites, one turn at a time. They live as long as the app does: a draft is on no disk. */
interface FolderRewrites {
  bySlug: ReadonlyMap<string, AnswerRewrite>;
  turn: RewriteTurn | null;
  /** Stops the running turn at the agent; null until it has started. */
  stop: (() => void) | null;
}

const NOTHING: FolderRewrites = { bySlug: new Map(), turn: null, stop: null };
const folders = new Map<string, FolderRewrites>();
const listeners = new Set<() => void>();

export function subscribeRewrites(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const readRewrites = (folder: string): FolderRewrites => folders.get(folder) ?? NOTHING;

export function changeRewrites(folder: string, change: Partial<Omit<FolderRewrites, 'bySlug'>>): void {
  folders.set(folder, { ...readRewrites(folder), ...change });
  listeners.forEach((listener) => listener());
}

/** Puts one answer's rewrite in its place, or takes it away. */
export function putRewrite(folder: string, slug: string, rewrite: AnswerRewrite | null): void {
  const current = readRewrites(folder);
  const bySlug = new Map(current.bySlug);
  if (rewrite) bySlug.set(slug, rewrite);
  else bySlug.delete(slug);
  folders.set(folder, { ...current, bySlug });
  listeners.forEach((listener) => listener());
}
