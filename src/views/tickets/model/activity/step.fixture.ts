import type { StepKind } from '@/shared/contract/work-status';

import type { StepOfTicket } from '../steps-of-ticket';

interface Did extends Partial<Pick<StepOfTicket, 'command' | 'place'>> {
  tool?: string;
  words?: string;
  kind?: StepKind | null;
  startedAtMs: number;
  /** `null` while it runs. */
  tookMs?: number | null;
  failed?: boolean;
  scriptLines?: number;
}

/** A step of the session itself: `pnpm test` in front of everybody, seen whole, unless told otherwise. */
export function stepOf({ tool = 'Bash', words = 'pnpm test', command = words, kind = null, startedAtMs, tookMs = 5_000, failed = false, place = 'in-front', scriptLines }: Did): StepOfTicket {
  return {
    key: `${startedAtMs} ${words}`,
    isOfSubagent: false,
    command,
    place,
    step: { tool, line: { words: words.split(' '), description: null, scriptLines: scriptLines ?? null, kind }, startedAtMs, endedAtMs: tookMs === null ? null : startedAtMs + tookMs, failed, behind: null, endIsProof: false },
  };
}
