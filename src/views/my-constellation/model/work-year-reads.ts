import type { WorkYear } from '@/shared/contract/agent-harness';
import type { readWorkYear } from '@/shared/lib/work-year/tauri-work-year';

type YearReply = Awaited<ReturnType<typeof readWorkYear>>;
export type YearFailure = Extract<YearReply, { kind: 'failed' }>['failure']['code'];

/** What is known of one folder's year. A failed read keeps the year an earlier one told. */
export interface YearShown {
  year: WorkYear | null;
  failure: YearFailure | null;
  isReading: boolean;
}

/** One read walks a year of Git history, so a return within this shows the answer it already has. */
const FRESH_MS = 10 * 60_000;

const NOTHING_YET: YearShown = { year: null, failure: null, isReading: false };

/** The years read since Atlas started, by folder: a page that leaves and returns finds its answer, or the read still going. */
export function createWorkYearReads(read: (vaultPath: string) => Promise<YearReply>, nowMs: () => number) {
  const shown = new Map<string, YearShown>();
  const toldAtMs = new Map<string, number>();
  const readers = new Set<() => void>();
  const show = (vaultPath: string, next: YearShown) => {
    shown.set(vaultPath, next);
    for (const reader of readers) reader();
  };
  const of = (vaultPath: string) => shown.get(vaultPath) ?? NOTHING_YET;

  async function readAgain(vaultPath: string): Promise<void> {
    if (of(vaultPath).isReading) return;
    show(vaultPath, { ...of(vaultPath), isReading: true });
    const reply = await read(vaultPath);
    if (reply.kind === 'ok') toldAtMs.set(vaultPath, nowMs());
    show(vaultPath, reply.kind === 'ok' ? { year: reply.value, failure: null, isReading: false } : { year: of(vaultPath).year, failure: reply.failure.code, isReading: false });
  }

  return {
    of,
    readAgain,
    async readUnlessFresh(vaultPath: string): Promise<void> {
      const { year, failure } = of(vaultPath);
      if (year && !failure && nowMs() - toldAtMs.get(vaultPath)! < FRESH_MS) return;
      await readAgain(vaultPath);
    },
    subscribe(reader: () => void): () => void {
      readers.add(reader);
      return () => readers.delete(reader);
    },
  };
}
