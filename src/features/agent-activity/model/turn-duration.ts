import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';

/**
 * Duration of a finished turn as parts for the messages. Under a second says nothing (a single write
 * lasts 0 ms), so it is left out. One precision at every size: the largest unit, then the next only
 * when not zero.
 */
type TurnDuration =
  | { unit: 'seconds'; seconds: number }
  | { unit: 'minutes'; minutes: number; seconds: number }
  | { unit: 'hours'; hours: number; minutes: number };

/** The shortest duration worth a word. */
const TURN_DURATION_FLOOR_MS = 1000;

export function turnDuration(ms: number): TurnDuration | null {
  if (!Number.isFinite(ms) || ms < TURN_DURATION_FLOOR_MS) return null;
  const { hours, minutes, seconds } = elapsedParts(ms);
  if (hours > 0) return { unit: 'hours', hours, minutes };
  if (minutes > 0) return { unit: 'minutes', minutes, seconds };
  return { unit: 'seconds', seconds };
}

export function formatTurnDuration(t: (key: string, values: Record<string, number>) => string, ms: number): string | null {
  const parts = turnDuration(ms);
  if (parts === null) return null;
  if (parts.unit === 'hours') return t('durationHours', { hours: parts.hours, minutes: parts.minutes });
  if (parts.unit === 'minutes') return t('durationMinutes', { minutes: parts.minutes, seconds: parts.seconds });
  return t('durationSeconds', { seconds: parts.seconds });
}
