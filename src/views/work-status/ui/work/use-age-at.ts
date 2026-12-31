import { roundAgeOf, stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { useAgeWords } from '@/widgets/work-monitor';

/** How long ago something was, by the clock of the list it stands in: it moves with the next read, and no row keeps a timer. */
export function useAgeAt(): (sinceMs: number, nowMs: number) => string {
  const words = useAgeWords();
  return (sinceMs, nowMs) => words(stepAgeOf(sinceMs, nowMs, 'active').text);
}

/** The same in one unit up to days, such as "2 h" or "3 days"; `null` in the first minute. */
export function useRoundAgeAt(): (sinceMs: number, nowMs: number) => string | null {
  const words = useAgeWords();
  return (sinceMs, nowMs) => {
    const age = roundAgeOf(sinceMs, nowMs);
    return age && words(age);
  };
}
