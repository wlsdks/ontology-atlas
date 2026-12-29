import type { StartedWorkAtPlaceOutput, TaskAtPlace } from '@/shared/contract/work-changes';
import type { WikiChange, WikiPartOutput } from '@/shared/contract/wiki';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';

export type PlaceRead = Exclude<StartedWorkAtPlaceOutput, { kind: 'map-moved' }>;

/** What may be said of a place now. Only a whole and present answer says that nobody is there. */
export type Meeting =
  | { is: 'reading' }
  | { is: 'failed' }
  /** The map lost it, or its code. */
  | { is: 'noCode' }
  | { is: 'met'; most: TaskAtPlace; others: number; untold: number; isOld: boolean }
  /** So many tasks could not be read, and none of the others is there. */
  | { is: 'untold'; count: number }
  | { is: 'nobody' };

export function meetingOf({ value, isOld, hasFailed }: LiveFact<PlaceRead>): Meeting {
  const unknown: Meeting = { is: hasFailed ? 'failed' : 'reading' };
  if (value === undefined) return unknown;
  if (value.kind === 'unread') return { is: 'failed' };
  if (value.kind === 'no-such-place') return { is: 'noCode' };
  const [most, ...others] = value.now.tasks;
  const { untold } = value.now;
  if (most) return { is: 'met', most, others: others.length, untold, isOld };
  if (isOld) return unknown;
  return untold > 0 ? { is: 'untold', count: untold } : { is: 'nobody' };
}

export interface LastReason {
  at: string;
  says: string;
}

/** The newest of the changes that still stand there and said why; `null` where none did. */
export function lastReasonOf(part: WikiPartOutput): LastReason | null {
  if (part.kind !== 'read') return null;
  const saidWhy = [...part.reasons, ...part.repairs, ...part.rest].flatMap(({ committedAt, lead }: WikiChange) => (committedAt === null || lead === '' ? [] : [{ at: committedAt, says: lead }]));
  return saidWhy.reduce<LastReason | null>((newest, one) => (newest === null || one.at > newest.at ? one : newest), null);
}
