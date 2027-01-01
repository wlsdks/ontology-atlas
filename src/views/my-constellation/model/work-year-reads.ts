import type { DaysSoFar, WorkYear } from '@/shared/contract/agent-harness';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import type { readWorkYear, readWorkYearSoFar } from '@/shared/lib/work-year/tauri-work-year';

type YearReply = Awaited<ReturnType<typeof readWorkYear>>;
export type YearFailure = Extract<YearReply, { kind: 'failed' }>['failure']['code'];

/** What is known of one folder's year. A failed or partial read keeps the fuller year an earlier one told. */
export interface YearShown {
  year: WorkYear | null;
  failure: YearFailure | 'partial' | null;
  isReading: boolean;
  /** While the first year is read: the days met until now. */
  soFar: DaysSoFar | null;
}

/** One read walks a year of Git history, so a return within this shows the answer it already has. */
const FRESH_MS = 10 * 60_000;
/** A page opened again and again would otherwise repeat a read that this computer cannot finish. */
const PAUSE_MS = 60_000;
/** A read that broke off, so an earlier one may tell more. */
const BROKEN_OFF_GAPS = ['too-slow', 'unreadable'] as const;

const NOTHING_YET: YearShown = { year: null, failure: null, isReading: false, soFar: null };
/** Six times while the history of a big project is walked, each an answer from memory. */
const SO_FAR_ASK_MS = 60;

const brokenOffIn = ({ commitGaps, sessionGaps }: WorkYear) => [
  ...BROKEN_OFF_GAPS.filter((gap) => commitGaps.includes(gap)).map((gap) => `commits.${gap}`),
  ...(sessionGaps.includes('unreadable') ? ['sessions.unreadable'] : []),
];

/** Whether `next` broke off at a source `before` had told. */
function tellsLess(next: WorkYear, before: WorkYear): boolean {
  const known = brokenOffIn(before);
  return brokenOffIn(next).some((gap) => !known.includes(gap));
}

/** The years read since Atlas started, by folder: a page that leaves and returns finds its answer, or the read still going. */
export function createWorkYearReads(read: (vaultPath: string) => Promise<YearReply>, readSoFar: typeof readWorkYearSoFar, nowMs: () => number, today: () => string) {
  const shown = new Map<string, YearShown>();
  const attempts = new Map<string, { atMs: number; date: string }>();
  const readers = new Set<() => void>();
  const underWay = new Map<string, symbol>();
  const show = (vaultPath: string, next: YearShown) => {
    shown.set(vaultPath, next);
    for (const reader of readers) reader();
  };
  const of = (vaultPath: string) => shown.get(vaultPath) ?? NOTHING_YET;

  /** A clock set back would keep an attempt young for as long as it was moved, so a negative age is none. */
  const attemptedWithin = (vaultPath: string, ms: number) => {
    const age = nowMs() - (attempts.get(vaultPath)?.atMs ?? -Infinity);
    return age >= 0 && age < ms;
  };

  /** Any gap but a computer that never tells conversations may be gone by the next look. */
  function isFresh(vaultPath: string): boolean {
    const { year, failure } = of(vaultPath);
    if (!year || failure || year.lastDate !== today()) return false;
    return year.commitGaps.length === 0 && year.sessionGaps.every((gap) => gap === 'unsupported') && attemptedWithin(vaultPath, FRESH_MS);
  }

  /** One press in Git ends this gap, so the next look asks at once: a wait would deny a name that is there. */
  const waitsForName = (vaultPath: string) => of(vaultPath).year?.commitGaps.includes('no-person') ?? false;

  /** Until the year is here, or every day of it is. */
  async function followDays(vaultPath: string, attempt: symbol): Promise<void> {
    const reply = await readSoFar(vaultPath);
    if (underWay.get(vaultPath) !== attempt || reply.kind === 'failed') return;
    const soFar = reply.value;
    if (soFar) show(vaultPath, { ...of(vaultPath), soFar });
    if (!soFar?.areAllKnown) pollAgain(() => void followDays(vaultPath, attempt), SO_FAR_ASK_MS);
  }

  async function readAgain(vaultPath: string): Promise<void> {
    if (of(vaultPath).isReading) return;
    const { year } = of(vaultPath);
    show(vaultPath, { ...of(vaultPath), isReading: true });
    const attempt = Symbol(vaultPath);
    underWay.set(vaultPath, attempt);
    const answer = read(vaultPath);
    if (!year) pollAgain(() => { if (underWay.get(vaultPath) === attempt) void followDays(vaultPath, attempt); }, SO_FAR_ASK_MS);
    const reply = await answer;
    underWay.delete(vaultPath);
    attempts.set(vaultPath, { atMs: nowMs(), date: today() });
    if (reply.kind === 'failed') show(vaultPath, { year, failure: reply.failure.code, isReading: false, soFar: null });
    else if (year && tellsLess(reply.value, year)) show(vaultPath, { year, failure: 'partial', isReading: false, soFar: null });
    else show(vaultPath, { year: reply.value, failure: null, isReading: false, soFar: null });
  }

  return {
    of,
    readAgain,
    async readOnOpening(vaultPath: string): Promise<void> {
      if (waitsForName(vaultPath) || (!isFresh(vaultPath) && !attemptedWithin(vaultPath, PAUSE_MS))) await readAgain(vaultPath);
    },
    /** For a window that comes forward with the page open, however often: once in ten minutes, once on a new day, and each time while Git has no name. */
    async readOnReturn(vaultPath: string): Promise<void> {
      const isNewDay = of(vaultPath).year?.lastDate !== today() && attempts.get(vaultPath)?.date !== today();
      if (isNewDay || waitsForName(vaultPath) || !attemptedWithin(vaultPath, FRESH_MS)) await readAgain(vaultPath);
    },
    subscribe(reader: () => void): () => void {
      readers.add(reader);
      return () => readers.delete(reader);
    },
  };
}
